/*
 * The merge rules of ADR 0018. The rows that came in wait in `sync_waiting`. This reads them with every row of the
 * store that they touch, works out what each row becomes, and writes that in one transaction.
 *
 * The rules are of two sorts. First each row on its own: one side changed, or both (the newest wins). Then the rows
 * together: a card needs its note and its deck, a deck its parent, a schedule its answers. Where a rule changes a
 * row, the row is marked changed here, so it goes to the server and the other devices take it.
 */
import { createScheduler, knownSchedule, RATINGS, type Schedule, type Scheduler } from "../schedule";
import { outcomesOf } from "../review";
import { loadSettings, type Aim, AIMS } from "../settings";
import { insertRows, sql, updateRows, type Row as SqlRow, type RowUpdate, type Sql } from "../rows";
import type { SqlValue, Statement, Store } from "../store";
import {
  canonical, CARD_COLUMNS, DECK_COLUMNS, guidOfKey, isAnswer, NOTE_COLUMNS, parseCardKey, parseReviewKey, readLocal, readState,
  REVIEW_COLUMNS, SCHEDULE_COLUMN_LIST, SEEN, type Data, type LocalRow,
} from "./local";
import { KINDS, type Kind, type Row } from "./wire";

/** What a row becomes. */
type Out = { deleted: boolean; data: Data | null; changed: number; base: number; dirty: boolean };

type Item = {
  kind: Kind;
  key: string;
  /** What the store holds now. Missing: the store never had the row. */
  local?: LocalRow;
  /** The newest version that came in. It is news when its `seq` is past `local.base`. */
  remote?: Row;
  out?: Out;
  /** A row it needs is not here yet: it stays waiting, and nothing of it is written. */
  hold?: boolean;
};

/** Adds to the list at `key`. A new list for each entry would take minutes for a big collection. */
function add<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const news = (it: Item) => !!it.remote && (!it.local || it.remote.seq > it.local.base);
const alive = (it: Item | undefined) => !!it?.out && !it.out.deleted;
const localData = (it: Item) => (it.local && !it.local.deleted ? it.local.data : null);
/** Data to bring a row back with, from whichever side still has it. */
const source = (it: Item): Data | null => it.out?.data ?? localData(it) ?? (it.remote && !it.remote.deleted ? it.remote.data : null);
const baseOf = (it: Item) => Math.max(it.local?.base ?? 0, it.remote?.seq ?? 0);
const time = (it: Item | undefined) => (alive(it) ? it!.out!.changed : 0);

/** A schedule is the same when its columns are: the times of its answers can differ. */
const sameData = (kind: Kind, a: Data | null, b: Data | null) =>
  kind === "schedule" && a && b ? SCHEDULE_COLUMN_LIST.every((c) => (a[c] ?? null) === (b[c] ?? null)) : canonical(a) === canonical(b);

/** The newest of two versions of one row; a tie goes to the greater JSON text, so that all devices choose the same. */
const newer = (a: { changed: number; data: Data | null }, b: { changed: number; data: Data | null }) =>
  a.changed !== b.changed ? a.changed > b.changed : canonical(a.data) > canonical(b.data);

const fromRemote = (row: Row): Out => ({ deleted: row.deleted, data: row.deleted ? null : row.data, changed: row.changed, base: row.seq, dirty: false });

/** Each row on its own. */
function mergeOne(it: Item): Out | undefined {
  const { local, remote } = it;
  if (!local) return remote && fromRemote(remote);
  const mine: Out = { deleted: local.deleted, data: local.data, changed: local.changed, base: local.base, dirty: local.dirty };
  if (!news(it)) return mine;
  const theirs = fromRemote(remote!);
  if (theirs.deleted === local.deleted && sameData(it.kind, local.data, theirs.data)) return theirs;
  if (!local.dirty || newer(remote!, local)) return theirs;
  return { ...mine, base: remote!.seq };
}

/** Thrown when a row is needed that only the server has: the sync then gets every row, and merges again. */
export class NeedsAll extends Error {}

type Items = Record<Kind, Map<string, Item>>;

type Waiting = { kind: Kind; key: string; seq: number; changed: number; deleted: number; data: string | null };

/** The rows that wait, and each row of the store that a rule about them can look at. */
async function load(store: Store): Promise<{ items: Items; topSeq: number }> {
  const items = Object.fromEntries(KINDS.map((k) => [k, new Map<string, Item>()])) as Items;
  const item = (kind: Kind, key: string) => {
    let it = items[kind].get(key);
    if (!it) items[kind].set(key, (it = { kind, key }));
    return it;
  };
  const waiting = await store.all<Waiting>("SELECT kind, key, seq, changed, deleted, data FROM sync_waiting");
  let topSeq = 0;
  const guids = new Set<string>();
  const decksIn: string[] = [];
  for (const w of waiting) {
    item(w.kind, w.key).remote = { kind: w.kind, key: w.key, seq: w.seq, changed: w.changed, deleted: !!w.deleted, data: w.data === null ? null : JSON.parse(w.data) };
    topSeq = Math.max(topSeq, w.seq);
    const guid = guidOfKey(w.kind, w.key);
    if (guid !== null) guids.add(guid);
    else if (w.kind === "deck") decksIn.push(w.key);
  }
  for (const kind of ["setting", "deck"] as const) for (const row of await readLocal(store, kind, "true")) item(kind, row.key).local = row;

  // The cards of every deck that came in, of the decks below it, and of every deck that is deleted.
  const touched = await store.all<{ guid: string }>(
    `WITH RECURSIVE touched(id) AS (
       SELECT id FROM deck WHERE uid IN (SELECT value FROM json_each(?)) OR deleted_at IS NOT NULL
       UNION SELECT deck.id FROM deck JOIN touched ON deck.parent_id = touched.id)
     SELECT DISTINCT note.guid FROM card JOIN note ON note.id = card.note_id WHERE card.deck_id IN (SELECT id FROM touched)`,
    [JSON.stringify(decksIn)],
  );
  for (const { guid } of touched) guids.add(guid);
  const wanted = JSON.stringify([...guids]);
  for (const kind of ["note", "card", "schedule", "review"] as const) {
    for (const row of await readLocal(store, kind, "s.guid IN (SELECT value FROM json_each(?))", [wanted])) item(kind, row.key).local = row;
  }
  return { items, topSeq };
}

/**
 * First sync of a login: a deck here and a deck on the server with the same full name are one deck, so the deck
 * here takes the server's uid. Gives the uids it changed.
 */
function matchDecks(items: Items): [from: string, to: string][] {
  const path = (data: (uid: string) => Data | null, uid: string, seen = new Set<string>()): string | null => {
    const d = data(uid);
    if (!d || seen.has(uid)) return null;
    seen.add(uid);
    if (d.parent === null) return String(d.name);
    const above = path(data, d.parent as string, seen);
    return above === null ? null : `${above}::${d.name}`;
  };
  const mine = (uid: string) => {
    const it = items.deck.get(uid);
    return it ? localData(it) : null;
  };
  const theirs = (uid: string) => items.deck.get(uid)?.remote?.data ?? null;
  const free = new Map<string, string[]>();
  for (const it of [...items.deck.values()].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    if (!it.local || it.local.base !== 0 || it.remote || localData(it)?.deleted_at !== null) continue;
    const full = path(mine, it.key);
    if (full !== null) add(free, full, it.key);
  }
  const renames: [string, string][] = [];
  for (const it of [...items.deck.values()].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    if (it.local || !it.remote || it.remote.deleted || it.remote.data!.deleted_at !== null) continue;
    const full = path(theirs, it.key);
    const from = full === null ? undefined : free.get(full)?.shift();
    if (from !== undefined) renames.push([from, it.key]);
  }
  const to = new Map(renames);
  for (const [from, key] of renames) {
    const old = items.deck.get(from)!;
    items.deck.get(key)!.local = { ...old.local!, key };
    items.deck.delete(from);
  }
  const renamed = (it: Item, column: "parent" | "deck") => {
    const data = it.local?.data;
    const next = data && to.get(data[column] as string);
    if (next) it.local = { ...it.local!, data: { ...data, [column]: next } };
  };
  items.deck.forEach((it) => renamed(it, "parent"));
  items.card.forEach((it) => renamed(it, "deck"));
  return renames;
}

/** The rows of one guid: its note, and its cards with their schedules and answers. */
type Family = { guid: string; cards: string[] };

/** The rules about rows that need each other. It runs until no rule changes a row. */
function settleTree(items: Items, full: boolean) {
  const families = new Map<string, Family>();
  const reviewsOf = new Map<string, Item[]>();
  for (const [key] of items.card) {
    const { guid } = parseCardKey(key);
    let family = families.get(guid);
    if (!family) families.set(guid, (family = { guid, cards: [] }));
    family.cards.push(key);
  }
  for (const [key, it] of items.review) add(reviewsOf, parseReviewKey(key).card, it);
  const noteOf = (card: string) => items.note.get(parseCardKey(card).guid);
  const hasOtherCard = (card: string) => families.get(parseCardKey(card).guid)!.cards.some((other) => other !== card && alive(items.card.get(other)));
  /** The newest change of a card: of the card, its schedule, its answers, and the text on it. */
  const familyTime = (card: string) =>
    Math.max(time(items.card.get(card)), time(items.schedule.get(card)), ...(reviewsOf.get(card) ?? []).map(time), time(noteOf(card)));

  const cardsIn = new Map<string, string[]>();
  const decksIn = new Map<string, string[]>();
  const index = () => {
    cardsIn.clear();
    decksIn.clear();
    for (const [key, it] of items.card) if (alive(it)) add(cardsIn, it.out!.data!.deck as string, key);
    for (const [key, it] of items.deck) {
      const parent = alive(it) ? (it.out!.data!.parent as string | null) : null;
      if (parent !== null) add(decksIn, parent, key);
    }
  };
  /** The newest change of a deck: of itself, of its cards and of the decks below it. */
  const deckTime = (uid: string, seen = new Set<string>()): number => {
    if (seen.has(uid)) return 0;
    seen.add(uid);
    return Math.max(time(items.deck.get(uid)), ...(cardsIn.get(uid) ?? []).map(familyTime), ...(decksIn.get(uid) ?? []).map((d) => deckTime(d, seen)));
  };

  let moved = true;
  const revive = (it: Item, at: number): boolean => {
    const data = source(it);
    if (!data) {
      // This device deleted it, and the server may still hold it: get all rows, then there is data to bring it back.
      if (!full && it.local?.deleted && it.local.dirty) throw new NeedsAll();
      it.hold = true;
      return false;
    }
    it.out = { deleted: false, data, changed: at, base: baseOf(it), dirty: true };
    moved = true;
    return true;
  };
  const kill = (it: Item | undefined, at: number) => {
    if (!it || !alive(it)) return;
    it.out = { deleted: true, data: null, changed: at, base: baseOf(it), dirty: true };
    moved = true;
  };
  /**
   * What hangs on a deleted card goes, but not what changed after the delete: a device that still has the card
   * brings it back for that. Until then it waits.
   */
  const killOlder = (card: string, at: number) => {
    for (const it of [items.schedule.get(card), ...(reviewsOf.get(card) ?? [])]) if (time(it) <= at) kill(it, at);
  };
  const killCard = (card: string, at: number) => {
    kill(items.card.get(card), at);
    kill(items.schedule.get(card), at);
    for (const review of reviewsOf.get(card) ?? []) kill(review, at);
  };

  while (moved) {
    moved = false;
    index();
    for (const [key, card] of items.card) {
      if (card.hold) continue;
      if (alive(card)) {
        const note = noteOf(key);
        const deck = items.deck.get(card.out!.data!.deck as string);
        if (!note?.out || !deck?.out) {
          card.hold = true;
          continue;
        }
        if (note.out.deleted) {
          if (familyTime(key) > note.out.changed) revive(note, familyTime(key));
          else killCard(key, note.out.changed);
        }
        if (alive(card) && deck.out.deleted) {
          if (familyTime(key) > deck.out.changed) revive(deck, familyTime(key));
          else killCard(key, deck.out.changed);
        }
      } else if (card.out) {
        // Deleted, and another side may have changed what hangs on it since.
        const note = noteOf(key);
        const newest = Math.max(
          time(items.schedule.get(key)),
          ...(reviewsOf.get(key) ?? []).map(time),
          // A note that lost its last card: an edit of its text since then brings the card back.
          hasOtherCard(key) ? 0 : time(note),
        );
        // A delete that went everywhere leaves no data: then nothing can bring the card back.
        const canReturn = source(card) !== null || (!full && !!card.local?.deleted && card.local.dirty);
        if (newest > card.out.changed && canReturn) revive(card, newest);
        else if (newest > 0) killOlder(key, card.out.changed);
      }
    }
    for (const [uid, deck] of items.deck) {
      if (deck.hold || !alive(deck) || deck.out!.data!.parent === null) continue;
      const parent = items.deck.get(deck.out!.data!.parent as string);
      if (!parent?.out) {
        deck.hold = true;
        continue;
      }
      if (!parent.out.deleted) continue;
      const newest = deckTime(uid);
      if (newest > parent.out.changed) revive(parent, newest);
      else {
        // The deck goes with its parent. Its cards follow in the next turn.
        kill(deck, parent.out.changed);
      }
    }
  }

  // A schedule goes where its card goes.
  for (const [key, card] of items.card) {
    const schedule = items.schedule.get(key);
    if (card.hold) continue;
    if (!alive(card)) {
      if (card.out && time(schedule) <= card.out.changed) kill(schedule, card.out.changed);
    }
    else if (schedule && !alive(schedule)) revive(schedule, card.out!.changed);
    // A card that is new here comes with its schedule, so that the schedule here shows every answer here.
    if (alive(card) && !localData(card) && !alive(schedule)) card.hold = true;
  }
  // A card that was deleted and is back gets the answers that went with the delete.
  for (const [key, card] of items.card) {
    if (card.hold || !alive(card)) continue;
    const died = card.local?.deleted ? card.local.changed : news(card) && card.remote!.deleted ? card.remote!.changed : null;
    if (died === null) continue;
    for (const review of reviewsOf.get(key) ?? []) {
      // An older mark is a rating that was undone: it stays undone.
      if (!review.out?.deleted || review.out.changed < died - 1000) continue;
      // Its delete is not sent yet, so the server can still hold it: revive asks for every row then.
      if (source(review) || (review.local?.dirty && review.local.base > 0)) revive(review, card.out!.changed);
    }
  }
  // A note lives as long as one of its cards, as the store's own trigger says.
  const cardsOf = (guid: string) => (families.get(guid)?.cards ?? []).map((k) => items.card.get(k)!);
  for (const [guid, note] of items.note) {
    const cards = cardsOf(guid);
    if (!alive(note) || cards.some((c) => alive(c) || c.hold)) continue;
    const dead = cards.filter((c) => c.out?.deleted);
    if (dead.length > 0) kill(note, Math.max(...dead.map((c) => c.out!.changed)));
  }
  // What cannot be written makes what hangs on it wait too.
  const written = (it: Item | undefined) => !!it && (it.hold ? localData(it) !== null : alive(it));
  for (let held = true; held; ) {
    held = false;
    const hold = (it: Item | undefined) => {
      if (it && !it.hold) held = it.hold = true;
    };
    for (const it of items.deck.values()) {
      if (alive(it) && it.out!.data!.parent !== null && !written(items.deck.get(it.out!.data!.parent as string))) hold(it);
    }
    for (const [key, card] of items.card) {
      if (alive(card) && (!written(noteOf(key)) || !written(items.deck.get(card.out!.data!.deck as string)))) hold(card);
    }
    for (const [guid, note] of items.note) {
      const cards = cardsOf(guid);
      if (!alive(note) || cards.some(written)) continue;
      // A new note goes in only with a card. A note that is here would go with its last card (the store's own
      // trigger), so while another card of it waits, the deletes wait too.
      if (!localData(note)) hold(note);
      else {
        for (const card of cards.filter((c) => localData(c) !== null)) {
          hold(card);
          hold(items.schedule.get(card.key));
          for (const review of reviewsOf.get(card.key) ?? []) hold(review);
        }
      }
    }
    // A deck or a note cannot be deleted while something that waits is still in it.
    for (const [key, card] of items.card) {
      const data = card.hold ? localData(card) : null;
      if (!data) continue;
      for (const above of [items.deck.get(data.deck as string), noteOf(key)]) if (above?.out?.deleted) hold(above);
    }
    for (const deck of items.deck.values()) {
      const data = deck.hold ? localData(deck) : null;
      const parent = data && data.parent !== null ? items.deck.get(data.parent as string) : undefined;
      if (parent?.out?.deleted) hold(parent);
    }
    for (const [key, it] of items.schedule) if (alive(it) && !written(items.card.get(key))) hold(it);
    for (const [key, it] of items.review) if (alive(it) && !written(items.card.get(parseReviewKey(key).card))) hold(it);
  }

  // A card changed after its deck was deleted brings the deck back, and the decks above it.
  const gone = (uid: string) => (alive(items.deck.get(uid)) ? (items.deck.get(uid)!.out!.data!.deleted_at as number | null) : null);
  const change = (uid: string, deletedAt: number | null, at: number) => {
    const deck = items.deck.get(uid)!;
    deck.out = { ...deck.out!, data: { ...deck.out!.data!, deleted_at: deletedAt }, changed: at, dirty: true };
  };
  index();
  /** The decks that come back, with the time each was deleted. */
  const back = new Map<string, number>();
  const restore = (uid: string, at: number) => {
    const seen = new Set<string>();
    for (let next: string | null = uid; next !== null && !seen.has(next); next = items.deck.get(next)?.out?.data?.parent as string | null) {
      seen.add(next);
      const deletedAt = gone(next);
      if (deletedAt === null) continue;
      back.set(next, deletedAt);
      change(next, null, at);
    }
  };
  for (let again = true; again; ) {
    again = false;
    for (const [uid, deck] of items.deck) {
      const deletedAt = gone(uid);
      if (deck.hold || deletedAt === null) continue;
      const newest = Math.max(0, ...(cardsIn.get(uid) ?? []).map(familyTime));
      if (newest > deletedAt) {
        restore(uid, newest);
        again = true;
        continue;
      }
      // A deck that was put or made inside a deleted deck: the newest of the two wins.
      for (const below of decksIn.get(uid) ?? []) {
        if (deck.hold || items.deck.get(below)!.hold || gone(below) !== null || gone(uid) === null) continue;
        if (deckTime(below) > deletedAt) restore(uid, deckTime(below));
        else change(below, deletedAt, deletedAt);
        again = true;
      }
    }
  }

  // As with an Undo (`keepUndeleted`): what is in a deck that comes back counts as changed, just after the delete,
  // so that it wins over a device that dropped the deck for good.
  const keep = (it: Item | undefined, deletedAt: number) => {
    if (!alive(it) || it!.hold) return;
    it!.out = { ...it!.out!, changed: Math.max(it!.out!.changed, deletedAt + 1), base: baseOf(it!), dirty: true };
  };
  index();
  const keepDeck = (uid: string, deletedAt: number, seen: Set<string>) => {
    if (seen.has(uid)) return;
    seen.add(uid);
    keep(items.deck.get(uid), deletedAt);
    for (const card of cardsIn.get(uid) ?? []) {
      for (const it of [noteOf(card), items.card.get(card), items.schedule.get(card), ...(reviewsOf.get(card) ?? [])]) keep(it, deletedAt);
    }
    for (const below of decksIn.get(uid) ?? []) keepDeck(below, deletedAt, seen);
  };
  for (const [uid, deletedAt] of back) keepDeck(uid, deletedAt, new Set());
}

/** Two moves can make a loop of decks, and two sub-decks can get one name. */
function settleNames(items: Items, maxName: number) {
  const decks = items.deck;
  const data = (uid: string) => (alive(decks.get(uid)) && !decks.get(uid)!.hold ? decks.get(uid)!.out!.data! : null);
  const change = (uid: string, more: Data) => {
    const deck = decks.get(uid)!;
    deck.out = { ...deck.out!, data: { ...deck.out!.data!, ...more }, changed: deck.out!.changed + 1, dirty: true };
  };
  const uids = [...decks.keys()].sort();
  for (const start of uids) {
    const path: string[] = [];
    let at: string | null = start;
    while (at !== null && data(at) && !path.includes(at)) {
      path.push(at);
      at = data(at)!.parent as string | null;
    }
    if (at === null || !path.includes(at)) continue;
    // The deck of the loop that moved last goes to the top.
    const loop = path.slice(path.indexOf(at)).sort();
    const last = loop.reduce((a, b) => (decks.get(b)!.out!.changed >= decks.get(a)!.out!.changed ? b : a));
    change(last, { parent: null });
  }
  const siblings = new Map<string, Set<string>>();
  const clashes: string[] = [];
  for (const uid of uids) {
    const d = data(uid);
    if (!d || d.parent === null || d.deleted_at !== null) continue;
    let names = siblings.get(d.parent as string);
    if (!names) siblings.set(d.parent as string, (names = new Set()));
    if (names.has(d.name as string)) clashes.push(uid);
    else names.add(d.name as string);
  }
  for (const uid of clashes) {
    const d = data(uid)!;
    const names = siblings.get(d.parent as string)!;
    let name = d.name as string;
    for (let n = 2; names.has(name); n++) name = (d.name as string).slice(0, maxName - ` (${n})`.length).trimEnd() + ` (${n})`;
    names.add(name);
    change(uid, { name });
  }
}

type Answer = { time: number; kind: string; rating: number; before: string | null };

const answerOf = (key: string, data: Data | null): Answer | null => {
  if (!data) return null;
  const { time, kind } = parseReviewKey(key);
  return isAnswer(data.rating, kind) ? { time, kind, rating: data.rating as number, before: (data.before as string | null) ?? null } : null;
};

/** The schedule after one more answer, by the same rules as at the time of the answer. */
function giveAgain(scheduler: Scheduler, s: Schedule, answer: Answer, aim: Aim): Schedule {
  if (answer.kind === "reset") return { ...s, state: "new", due: null, stability: null, difficulty: null, step: 0, last_review: null, modified_at: answer.time };
  if (answer.kind === "known") return knownSchedule(s, answer.time);
  return outcomesOf(scheduler, s, answer.time, aim)[RATINGS[answer.rating - 1]!];
}

/**
 * A schedule must show every answer of its card. Where each side has answers that the other side's schedule does
 * not, take the first of them, start from the schedule before it, and give all answers from there again.
 */
async function settleSchedules(items: Items, aim: Aim) {
  const answers = new Map<string, Item[]>();
  for (const [key, it] of items.review) add(answers, parseReviewKey(key).card, it);
  let scheduler: Scheduler | null = null;
  for (const [key, it] of items.schedule) {
    const card = items.card.get(key);
    if (it.hold || !alive(it) || !card || card.hold || !alive(card)) continue;
    const local = it.local && !it.local.deleted ? it.local : null;
    // A card that is new here comes with its schedule.
    if (!local) continue;
    const theirs = news(it) && !it.remote!.deleted ? it.remote! : null;

    /** The answers that stay, those only here, those only there, and those that were taken back. */
    const all: Answer[] = [];
    const here = new Map<number, Answer>();
    const incoming: number[] = [];
    const lost: Answer[] = [];
    const undone: Answer[] = [];
    for (const review of answers.get(key) ?? []) {
      if (review.hold) continue;
      const mine = answerOf(review.key, localData(review));
      if (mine) here.set(mine.time, mine);
      if (alive(review)) {
        const answer = answerOf(review.key, review.out!.data);
        if (!answer) continue;
        all.push(answer);
        if (!review.local) incoming.push(answer.time);
        continue;
      }
      if (mine) lost.push(mine);
      else if (review.local?.deleted && review.local.dirty && review.local.old) {
        const answer = answerOf(review.key, JSON.parse(review.local.old) as Data);
        if (answer) undone.push(answer);
      }
    }
    if (!theirs && incoming.length === 0 && lost.length === 0) continue;

    /** Times of answers that the server's schedule misses (`there`) and that the schedule here misses (`mine`). */
    let missing: number[] = [];
    let unknown: number[] = [];
    if (theirs) {
      const seen = new Set((theirs.data!.seen as number[] | undefined) ?? []);
      const floor = seen.size >= SEEN ? Math.min(...seen) : -Infinity;
      missing = [...all.filter((a) => !seen.has(a.time) && a.time > floor), ...undone.filter((a) => seen.has(a.time))].map((a) => a.time);
      const undoneTimes = new Set(undone.map((a) => a.time));
      unknown = [...[...seen].filter((t) => !here.has(t) && !undoneTimes.has(t)), ...incoming.filter((t) => !seen.has(t) || !here.has(t)), ...lost.map((a) => a.time)];
      const set = (out: Out) => (it.out = out);
      const take = fromRemote(theirs);
      const keep: Out = { deleted: false, data: local.data, changed: local.changed, base: theirs.seq, dirty: true };
      const newest = local.dirty && newer(local, theirs) ? keep : take;
      if (sameData("schedule", local.data, theirs.data)) {
        set({ ...take, dirty: missing.length > 0 });
        continue;
      }
      if (missing.length === 0) {
        set(unknown.length > 0 || !local.dirty ? take : newest);
        continue;
      }
      if (unknown.length === 0 && local.dirty) {
        set(keep);
        continue;
      }
    } else unknown = [...incoming, ...lost.map((a) => a.time)];

    const known = new Map([...undone, ...lost, ...all].map((a) => [a.time, a]));
    const first = [...missing, ...unknown].filter((t) => known.has(t)).sort((a, b) => a - b)[0];
    const start = first === undefined ? null : known.get(first)!.before;
    // An answer from Anki keeps no schedule to start from: then the row's own rule stands.
    if (start === null || start === undefined) continue;
    scheduler ??= await createScheduler();
    let schedule = JSON.parse(start) as Schedule;
    for (const answer of all.filter((a) => a.time >= first!).sort((a, b) => a.time - b.time || (a.kind < b.kind ? -1 : 1))) {
      schedule = giveAgain(scheduler, schedule, answer, aim);
    }
    const data = Object.fromEntries(SCHEDULE_COLUMN_LIST.map((c) => [c, schedule[c as keyof Schedule] ?? null]));
    const changed = Math.max(local.changed, theirs?.changed ?? 0);
    it.out = { deleted: false, data, changed, base: baseOf(it), dirty: true };
  }
}

/** The local ids of new rows, found by what they are: SQLite gives the ids. */
const idOf: Record<Kind, (key: string, data: Data) => Sql | null> = {
  setting: () => null,
  deck: (uid) => sql("(SELECT id FROM deck WHERE uid = ?)", uid),
  note: (guid) => sql("(SELECT id FROM note WHERE guid = ?)", guid),
  card: (key) => cardId(key),
  schedule: (key) => cardId(key),
  review: (key) => {
    const { card, time, kind } = parseReviewKey(key);
    const id = cardId(card);
    return sql(`(SELECT MAX(id) FROM review WHERE card_id = ${id.sql} AND reviewed_at = ? AND kind = ?)`, ...id.params, time, kind);
  },
};

const cardId = (key: string) => {
  const { guid, ord } = parseCardKey(key);
  return sql("(SELECT card.id FROM card JOIN note ON note.id = card.note_id WHERE note.guid = ? AND card.ord = ?)", guid, ord);
};

const pick = (data: Data, columns: string[]): SqlRow => Object.fromEntries(columns.map((c) => [c, (data[c] ?? null) as SqlValue]));

const NEW_SCHEDULE: Data = { state: "new", due: null, stability: null, difficulty: null, reps: 0, lapses: 0, step: 0, last_review: null, modified_at: null };

const inList = (table: string, column: string, values: SqlValue[]): Statement[] =>
  values.length === 0 ? [] : [{ sql: `DELETE FROM ${table} WHERE ${column} IN (SELECT value FROM json_each(?))`, params: [JSON.stringify(values)] }];

/** The statements that write what the rows became. `content`: a deck, a card's words or a setting changed. */
function write(items: Items, renames: [string, string][]): { statements: Statement[]; content: boolean; notes: boolean } {
  const statements: Statement[] = [];
  const written = (kind: Kind) => [...items[kind].values()].filter((it) => !it.hold && it.out);
  const localLive = (it: Item) => !!it.local && !it.local.deleted;
  /** Rows to make, rows to change, rows to delete. */
  const sort = (kind: Kind) => {
    const made: Item[] = [];
    const changed: Item[] = [];
    const dropped: Item[] = [];
    for (const it of written(kind)) {
      if (it.out!.deleted) {
        if (localLive(it)) dropped.push(it);
      } else if (!localLive(it)) made.push(it);
      else if (!sameData(kind, it.local!.data, it.out!.data)) changed.push(it);
    }
    return { made, changed, dropped };
  };
  const [decks, notes, cards, schedules, reviews, settings] = (["deck", "note", "card", "schedule", "review", "setting"] as const).map(sort) as ReturnType<typeof sort>[];

  for (const [from, to] of renames) {
    statements.push(
      { sql: "UPDATE deck SET uid = ? WHERE uid = ?", params: [to, from] },
      { sql: "UPDATE sync_row SET key = ? WHERE kind = 'deck' AND key = ?", params: [to, from] },
    );
  }
  // A deleted row lets go of its id first: a new row can take it.
  for (const kind of KINDS) {
    const keys = written(kind).filter((it) => it.out!.deleted && it.local?.localId != null).map((it) => it.key);
    if (keys.length > 0) statements.push({ sql: "UPDATE sync_row SET local_id = NULL WHERE kind = ? AND key IN (SELECT value FROM json_each(?))", params: [kind, JSON.stringify(keys)] });
  }

  statements.push(...insertRows("deck", decks.made.map((it) => ({ uid: it.key, ...pick(it.out!.data!, DECK_COLUMNS) }))));
  statements.push(...updateRows("deck", decks.changed.map((it) => ({ set: pick(it.out!.data!, DECK_COLUMNS), where: { uid: it.key } }))));
  // Parents after all decks are there.
  statements.push(...[...decks.made, ...decks.changed].map((it) => ({ sql: "UPDATE deck SET parent_id = (SELECT id FROM deck WHERE uid = ?) WHERE uid = ?", params: [it.out!.data!.parent as string | null, it.key] })));

  statements.push(...insertRows("note", notes.made.map((it) => ({ guid: it.key, ...pick(it.out!.data!, NOTE_COLUMNS) }))));
  statements.push(...updateRows("note", notes.changed.map((it) => ({ set: pick(it.out!.data!, NOTE_COLUMNS), where: { guid: it.key } }))));

  const deckId = (uid: unknown) => sql("(SELECT id FROM deck WHERE uid = ?)", uid as string);
  statements.push(...insertRows("card", cards.made.map((it) => {
    const { guid, ord } = parseCardKey(it.key);
    const schedule = items.schedule.get(it.key);
    const state = alive(schedule) && !schedule!.hold ? schedule!.out!.data! : NEW_SCHEDULE;
    return { deck_id: deckId(it.out!.data!.deck), note_id: idOf.note(guid, {})!, ord, ...pick(it.out!.data!, CARD_COLUMNS), ...pick(state, SCHEDULE_COLUMN_LIST) };
  })));
  statements.push(...updateRows("card", cards.changed.map((it): RowUpdate => ({ set: { deck_id: deckId(it.out!.data!.deck), ...pick(it.out!.data!, CARD_COLUMNS) }, where: { id: it.local!.localId } }))));
  // A schedule is columns of its card. One of a new card is written with it.
  const newCards = new Set(cards.made.map((it) => it.key));
  statements.push(...updateRows("card", [...schedules.made.filter((it) => !newCards.has(it.key)), ...schedules.changed]
    .map((it) => ({ set: pick(it.out!.data!, SCHEDULE_COLUMN_LIST), where: { id: cardId(it.key) } }))));

  statements.push(...insertRows("review", reviews.made.map((it) => {
    const { card, time, kind } = parseReviewKey(it.key);
    return { card_id: cardId(card), reviewed_at: time, kind, ...pick(it.out!.data!, REVIEW_COLUMNS) };
  })));
  statements.push(...updateRows("review", reviews.changed.map((it) => ({ set: pick(it.out!.data!, REVIEW_COLUMNS), where: { id: it.local!.localId } }))));

  statements.push(...[...settings.made, ...settings.changed].map((it) => ({
    sql: "INSERT INTO setting (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
    params: [it.key, it.out!.data!.value as SqlValue],
  })));

  // Deletes, what hangs on a row before the row.
  statements.push(...inList("review", "id", reviews.dropped.map((it) => it.local!.localId)));
  statements.push(...inList("card", "id", cards.dropped.map((it) => it.local!.localId)));
  statements.push(...inList("note", "id", notes.dropped.map((it) => it.local!.localId)));
  if (decks.dropped.length > 0) {
    const ids = decks.dropped.map((it) => it.local!.localId);
    const list = JSON.stringify(ids);
    // Children first, so no cascade goes past a rule.
    statements.push({ sql: "UPDATE deck SET parent_id = NULL WHERE parent_id IN (SELECT value FROM json_each(?)) AND id IN (SELECT value FROM json_each(?))", params: [list, list] });
    statements.push(...ids.map((id) => ({ sql: "INSERT INTO sync_empty (deck) VALUES (?)", params: [id] })));
    statements.push(...inList("deck", "id", ids));
  }
  statements.push(...inList("setting", "name", settings.dropped.map((it) => it.key)));

  // The marks, for every row that is not as `sync_row` says.
  const marks: SqlRow[] = [];
  for (const kind of KINDS) {
    for (const it of written(kind)) {
      const { local } = it;
      const out = it.out!;
      // A row that is new and deleted keeps a mark too: a local row with its key must know the server's `seq`.
      if (local && local.deleted === out.deleted && local.base === out.base && local.dirty === out.dirty && local.changed === out.changed) continue;
      const id = out.deleted ? null : local && !local.deleted && local.localId !== null ? local.localId : idOf[kind](it.key, out.data!);
      const gone = out.deleted && kind === "review" ? (local?.old ?? (local?.data ? JSON.stringify({ rating: local.data.rating, before: local.data.before }) : null)) : null;
      marks.push({ kind, key: it.key, guid: guidOfKey(kind, it.key), local_id: id, base: out.base, changed: out.changed, dirty: out.dirty ? 1 : 0, deleted: out.deleted ? 1 : 0, old: gone });
    }
  }
  // Rows with an id from a subquery have more values than the others: each shape goes by itself.
  const shapes = new Map<number, SqlRow[]>();
  for (const row of marks) {
    const id = row.local_id;
    const shape = typeof id === "object" && id !== null && "params" in id ? id.params.length : -1;
    add(shapes, shape, row);
  }
  for (const rows of shapes.values()) {
    for (const { sql: insert, params } of insertRows("sync_row", rows)) {
      statements.push({
        sql: `${insert} ON CONFLICT (kind, key) DO UPDATE SET guid = excluded.guid, local_id = excluded.local_id, base = excluded.base,
          changed = excluded.changed, dirty = excluded.dirty, deleted = excluded.deleted, old = excluded.old`,
        params,
      });
    }
  }

  const changes = (s: ReturnType<typeof sort>) => s.made.length + s.changed.length + s.dropped.length;
  return { statements, content: changes(decks) + changes(notes) + changes(cards) + changes(settings) > 0, notes: notes.made.length + notes.changed.length > 0 };
}

export type Merged = { content: boolean };

/**
 * Merges the waiting rows into the store. Throws `NeedsAll`, or the store's error when a local write came in
 * after the read (see `changes`): the caller then tries again. `full`: every row of the server is waiting.
 */
export async function mergeWaiting(store: Store, { full, maxName }: { full: boolean; maxName: number }): Promise<Merged> {
  const state = await readState(store);
  const [{ waiting }] = await store.all<{ waiting: number }>("SELECT EXISTS (SELECT 1 FROM sync_waiting) AS waiting");
  if (!waiting) {
    if (state.first) await store.run("UPDATE sync_state SET first = 0");
    return { content: false };
  }
  const { items, topSeq } = await load(store);
  const renames = state.first ? matchDecks(items) : [];
  for (const kind of KINDS) for (const it of items[kind].values()) it.out = mergeOne(it);
  const settled = [...items.deck.values()].some(news);
  settleTree(items, full);
  if (settled) settleNames(items, maxName);
  const chosen = items.setting.get("aim")?.out?.data?.value as number | undefined;
  const aim = AIMS.find((a) => a === chosen) ?? (await loadSettings(store)).aim;
  await settleSchedules(items, aim);

  const { statements, content, notes } = write(items, renames);
  const done = KINDS.flatMap((kind): Statement[] => {
    const keys = [...items[kind].values()].filter((it) => it.remote && !it.hold).map((it) => it.key);
    return keys.length === 0 ? [] : [{ sql: "DELETE FROM sync_waiting WHERE kind = ? AND key IN (SELECT value FROM json_each(?))", params: [kind, JSON.stringify(keys)] }];
  });
  await store.batch([
    { sql: "INSERT INTO sync_guard (changes) VALUES (?)", params: [state.changes] },
    { sql: "PRAGMA defer_foreign_keys = ON" },
    { sql: "UPDATE sync_state SET writing = 1" },
    ...statements,
    ...done,
    { sql: "UPDATE sync_state SET writing = 0, first = 0, seq = MAX(seq, ?), media = MAX(media, ?)", params: [topSeq, notes ? 1 : 0] },
  ]);
  return { content };
}

