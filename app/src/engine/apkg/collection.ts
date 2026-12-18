import type { Store } from "../store";
import type { Catalog } from "./catalog";
import { dayStart, studiedDueToMs } from "./due";
import { BrokenFile } from "./errors";
import { mediaNamesIn } from "./media";
import type {
  CardState,
  ReadCard,
  ReadDeck,
  ReadNote,
  ReadReview,
  ReviewKind,
} from "./types";

type Row = Record<string, string | number | null | Uint8Array>;

const CARD_STATES: CardState[] = ["new", "learning", "review", "relearning"];
const REVIEW_KINDS: ReviewKind[] = ["learning", "review", "relearning", "filtered", "manual", "rescheduled"];
const SUSPENDED_QUEUE = -1;
const FLAG_BITS = 7;
const BATCH = 1000;

/** Names like `Norsk::Verb` become a tree. Names are stored with `\x1f` as the separator in new files. */
export function buildDeckTree(decks: { id: number; name: string }[]): ReadDeck[] {
  const roots: ReadDeck[] = [];
  for (const { id, name } of decks) {
    let level = roots;
    let node: ReadDeck | undefined;
    for (const part of name.split(/::|\x1f/)) {
      node = level.find((d) => d.name === part);
      if (!node) {
        node = { id: null, name: part, children: [] };
        level.push(node);
      }
      level = node.children;
    }
    node!.id = id;
  }
  const sortByName = (nodes: ReadDeck[]) => {
    nodes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    nodes.forEach((n) => sortByName(n.children));
  };
  sortByName(roots);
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
  const rows = await store.all<Row>("SELECT id, cid, ease, ivl, lastIvl, time, type FROM revlog");
  return rows.map((r) => ({
    id: r.id as number,
    cardId: r.cid as number,
    rating: r.ease as number,
    // A type this code does not know is not counted as a real answer.
    kind: REVIEW_KINDS[r.type as number] ?? "manual",
    interval: r.ivl as number,
    lastInterval: r.lastIvl as number,
    timeMs: r.time as number,
  }));
}

/** Stability and difficulty, only when Anki stored both. */
const memoryOf = (data: string): ReadCard["memory"] => {
  try {
    const { s, d } = JSON.parse(data);
    return typeof s === "number" && typeof d === "number" ? { stability: s, difficulty: d } : null;
  } catch {
    return null;
  }
};

export interface CardRows {
  cards: ReadCard[];
  /** True when some card is not in the new queue. */
  hasScheduling: boolean;
}

export async function readCards(
  store: Store,
  { counter }: Catalog,
  step: (done: number, total: number) => void,
): Promise<CardRows> {
  const rows = await store.all<Row>(
    "SELECT id, nid, did, ord, type, queue, due, ivl, reps, lapses, odue, odid, flags, data FROM cards",
  );
  const cards: ReadCard[] = [];
  for (const r of rows) {
    const state = CARD_STATES[r.type as number];
    if (!state) throw new BrokenFile(`Card ${r.id} has an unknown type.`);
    // A card in a filtered deck keeps its real deck and due in `odid` and `odue`.
    const inFilteredDeck = r.odid !== 0;
    const due = (inFilteredDeck ? r.odue : r.due) as number;
    const base = {
      id: r.id as number,
      noteId: r.nid as number,
      template: r.ord as number,
      deckId: (inFilteredDeck ? r.odid : r.did) as number,
      suspended: r.queue === SUSPENDED_QUEUE,
      interval: r.ivl as number,
      reps: r.reps as number,
      lapses: r.lapses as number,
      flag: (r.flags as number) & FLAG_BITS,
      memory: memoryOf(r.data as string),
    };
    if (state === "new") cards.push({ ...base, state, position: due });
    else {
      // Review cards count days. Learning cards may count seconds instead.
      const dueAt = state === "review" ? dayStart(due, counter) : studiedDueToMs(due, counter);
      cards.push({ ...base, state, dueAt });
    }
    if (cards.length % BATCH === 0) step(cards.length, rows.length);
  }
  step(cards.length, rows.length);
  return { cards, hasScheduling: rows.some((r) => r.queue !== 0) };
}

/** Media names the notes use, once each, in the order they first appear. */
export function usedMediaNames(notes: ReadNote[]): string[] {
  const names = new Set<string>();
  for (const note of notes) for (const field of note.fields) for (const name of mediaNamesIn(field)) names.add(name);
  return [...names];
}
