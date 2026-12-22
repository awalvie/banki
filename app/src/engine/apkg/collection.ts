import type { Store } from "../store";
import { dayStart, studiedDueToMs, type DayCounter } from "./due";
import { BrokenFile } from "./errors";
import { mediaNamesIn } from "./media";
import type { CardState, ReadCard, ReadDeck, ReadNote, ReadReview, ReviewKind } from "./types";
import type { Row } from "./util";

export const CARD_STATES: CardState[] = ["new", "learning", "review", "relearning"];
const REVIEW_KINDS: ReviewKind[] = ["learning", "review", "relearning", "filtered", "manual", "rescheduled"];
const SUSPENDED_QUEUE = -1;
const FLAG_BITS = 7;
/** Anki's built-in deck. A collection always has it. */
const DEFAULT_DECK_ID = 1;

/**
 * Names like `Norsk::Verb` become a tree. New files store the separator as `\x1f`.
 * `usedDeckIds` are the decks that hold cards.
 */
export function buildDeckTree(decks: { id: number; name: string; newPerDay?: number; newMixed?: boolean }[], usedDeckIds: Set<number>): ReadDeck[] {
  const roots: ReadDeck[] = [];
  for (const { id, name, newPerDay, newMixed } of decks) {
    let level = roots;
    let node: ReadDeck | undefined;
    for (const part of name.split(/::|\x1f/)) {
      node = level.find((d) => d.name === part);
      if (!node) {
        node = { id: null, name: part, children: [], isEmptyDefault: false };
        level.push(node);
      }
      level = node.children;
    }
    node!.id = id;
    if (newPerDay !== undefined) node!.newPerDay = newPerDay;
    if (newMixed) node!.newMixed = true;
  }
  const finish = (nodes: ReadDeck[]) => {
    nodes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const node of nodes) {
      node.isEmptyDefault = node.id === DEFAULT_DECK_ID && node.children.length === 0 && !usedDeckIds.has(node.id);
      finish(node.children);
    }
  };
  finish(roots);
  return roots;
}

export async function readNotes(store: Store): Promise<ReadNote[]> {
  const rows = await store.all<Row>("SELECT id, guid, mid, mod, tags, flds FROM notes");
  return rows.map((r) => ({
    id: r.id as number,
    guid: r.guid as string,
    noteTypeId: r.mid as number,
    fields: (r.flds as string).split("\x1f"),
    tags: (r.tags as string).split(" ").filter(Boolean),
    modifiedAt: (r.mod as number) * 1000,
  }));
}

export async function readReviews(store: Store): Promise<ReadReview[]> {
  const rows = await store.all<Row>("SELECT id, cid, ease, ivl, lastIvl, factor, time, type FROM revlog");
  return rows.map((r) => ({
    id: r.id as number,
    cardId: r.cid as number,
    rating: r.ease as number,
    kind: REVIEW_KINDS[r.type as number] ?? "unknown",
    interval: r.ivl as number,
    lastInterval: r.lastIvl as number,
    factor: r.factor as number,
    timeMs: r.time as number,
  }));
}

export const readCardRows = (store: Store): Promise<Row[]> =>
  store.all<Row>(
    "SELECT id, nid, did, ord, mod, type, queue, due, ivl, factor, reps, lapses, odue, odid, flags, data FROM cards",
  );

/** The card's `data` text is JSON. Anki writes `s` and `d` (FSRS) and `lrt` (last review, seconds). */
function readCardData(text: string): { memory: ReadCard["memory"]; lastReviewedAt: number | null } {
  let data: { s?: unknown; d?: unknown; lrt?: unknown } | null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  const { s, d, lrt } = data ?? {};
  return {
    memory: typeof s === "number" && typeof d === "number" ? { stability: s, difficulty: d } : null,
    lastReviewedAt: typeof lrt === "number" ? lrt * 1000 : null,
  };
}

export function cardFromRow(r: Row, counter: DayCounter): ReadCard {
  const state = CARD_STATES[r.type as number];
  if (!state) throw new BrokenFile(`Card ${r.id} has an unknown type.`);
  // A card in a filtered deck keeps its real deck and due in `odid` and `odue`.
  const inFilteredDeck = r.odid !== 0;
  const due = (inFilteredDeck ? r.odue : r.due) as number;
  const sourceData = r.data as string;
  const base = {
    id: r.id as number,
    noteId: r.nid as number,
    template: r.ord as number,
    deckId: (inFilteredDeck ? r.odid : r.did) as number,
    suspended: r.queue === SUSPENDED_QUEUE,
    interval: r.ivl as number,
    ease: ((r.factor as number) ?? 0) / 1000,
    reps: r.reps as number,
    lapses: r.lapses as number,
    flag: (r.flags as number) & FLAG_BITS,
    modifiedAt: (r.mod as number) * 1000,
    sourceData,
    ...readCardData(sourceData),
  };
  if (state === "new") return { ...base, state, position: due };
  // Review cards count days. Learning cards may count seconds instead.
  return { ...base, state, dueAt: state === "review" ? dayStart(due, counter) : studiedDueToMs(due, counter) };
}

/** Media names the notes use, once each, in the order they first appear. */
export function usedMediaNames(notes: ReadNote[]): string[] {
  const names = new Set<string>();
  for (const note of notes) for (const field of note.fields) for (const name of mediaNamesIn(field)) names.add(name);
  return [...names];
}
