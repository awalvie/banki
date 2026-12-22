import { subtree } from "./tree-sql";
import type { SqlValue, Store } from "./store";

/** Stars, tags and the filters of a card list (ADR 0011). */

/** Anki has flags 1 to 7 in `card.flags`; any of them is a star here. A new star is 2, Anki's orange. */
export const STAR_FLAG = 2;
/** Anki's default leech threshold (`rslib/src/deckconfig/mod.rs`, `leech_threshold: 8`). */
export const OFTEN_FORGOTTEN = 8;

/** Which cards to keep. All that are set must match. `tag` matches the tag and the tags under it (`a` matches `a::b`). */
export type CardFilter = { paused?: boolean; starred?: boolean; forgotten?: boolean; tag?: string };

/** How many cards of a deck and its sub-decks each filter finds. `tags` has every tag and every level above it. */
export type DeckFilters = { paused: number; starred: number; forgotten: number; tags: { name: string; cards: number }[] };

/** Cards that were just starred or unstarred: `ids` are the ones that changed. `undo` gives each its old flag back. */
export type StarredCards = { ids: number[]; undo(): Promise<void> };

/** The decks that are `deckId` and the live decks below it, as a subquery. */
const IN_TREE = `card.deck_id IN (WITH RECURSIVE ${subtree()} SELECT id FROM tree)`;

const STARRED = "(card.flags & 7) != 0";
const FORGOTTEN = `card.lapses >= ${OFTEN_FORGOTTEN}`;

/** Anki compares tags with no case. */
const tagKey = (tag: string) => tag.toLowerCase();
const byName = (a: string, b: string) => tagKey(a).localeCompare(tagKey(b));

/**
 * The tags in typed text, as Anki keeps them (`rslib/src/tags/register.rs`): spaces part the tags, `::` makes
 * levels, an empty level is "blank", one tag once whatever its case, in order of the alphabet.
 */
export function parseTags(text: string): string[] {
  const tags = new Map<string, string>();
  for (const word of text.normalize("NFC").split(/\s+/)) {
    // eslint-disable-next-line no-control-regex
    const clean = word.replace(/[\u0000-\u001f\u007f]/g, "");
    if (!clean) continue;
    const tag = clean.split("::").map((part) => part.trim() || "blank").join("::");
    if (!tags.has(tagKey(tag))) tags.set(tagKey(tag), tag);
  }
  return [...tags.values()].sort(byName);
}

/** The same tags, each in the spelling that a note has already, as Anki does it. */
export async function spellTags(store: Store, tags: string[]): Promise<string[]> {
  if (tags.length === 0) return tags;
  const rows = await store.all<{ tag: string }>("SELECT DISTINCT t.value AS tag FROM note, json_each(note.tags) AS t WHERE note.tags != '[]'");
  const known = new Map(rows.map((r) => [tagKey(r.tag), r.tag]));
  return tags.map((t) => known.get(tagKey(t)) ?? t);
}

/** Each list of tags in the deck, with the number of cards that have it. */
const tagLists = async (store: Store, deckId: number) =>
  (await store.all<{ tags: string; n: number }>(
    `SELECT note.tags, COUNT(*) AS n FROM card JOIN note ON note.id = card.note_id WHERE ${IN_TREE} AND note.tags != '[]' GROUP BY note.tags`,
    [deckId],
  )).map((r) => ({ tags: JSON.parse(r.tags) as string[], cards: r.n }));

/** The WHERE for the cards of a deck and its sub-decks that match `filter`. */
export async function cardFilter(store: Store, deckId: number, { paused, starred, forgotten, tag }: CardFilter = {}): Promise<{ where: string; params: SqlValue[] }> {
  const where = [IN_TREE];
  const params: SqlValue[] = [deckId];
  if (paused) where.push("card.suspended = 1");
  if (starred) where.push(STARRED);
  if (forgotten) where.push(FORGOTTEN);
  if (tag !== undefined) {
    // SQLite compares only ASCII with no case, so the stored spellings are found here.
    const want = tagKey(tag);
    const spellings = new Set((await tagLists(store, deckId)).flatMap((l) => l.tags).filter((t) => tagKey(t) === want || tagKey(t).startsWith(`${want}::`)));
    where.push("EXISTS (SELECT 1 FROM note, json_each(note.tags) AS t WHERE note.id = card.note_id AND t.value IN (SELECT value FROM json_each(?)))");
    params.push(JSON.stringify([...spellings]));
  }
  return { where: where.join(" AND "), params };
}

export async function deckFilters(store: Store, deckId: number): Promise<DeckFilters> {
  const [counts] = await store.all<Omit<DeckFilters, "tags">>(
    `SELECT COUNT(*) FILTER (WHERE card.suspended = 1) AS paused, COUNT(*) FILTER (WHERE ${STARRED}) AS starred, COUNT(*) FILTER (WHERE ${FORGOTTEN}) AS forgotten
     FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE ${IN_TREE}`,
    [deckId],
  );
  const tags = new Map<string, { name: string; cards: number }>();
  for (const list of await tagLists(store, deckId)) {
    // A card counts once for a level, also with two tags under it.
    const names = new Map<string, string>();
    for (const tag of list.tags) {
      const parts = tag.split("::");
      parts.forEach((_, i) => {
        const name = parts.slice(0, i + 1).join("::");
        names.set(tagKey(name), name);
      });
    }
    for (const [key, name] of names) {
      const tag = tags.get(key) ?? { name, cards: 0 };
      tag.cards += list.cards;
      tags.set(key, tag);
    }
  }
  return { ...counts, tags: [...tags.values()].sort((a, b) => byName(a.name, b.name)) };
}

/** Star or unstar. A star that is there keeps its number. Like pausing, this does not date the progress. */
export async function setStarred(store: Store, cardIds: number[], starred: boolean): Promise<StarredCards> {
  const was = await store.all<{ id: number; note_id: number; flags: number }>(
    `SELECT card.id, card.note_id, card.flags FROM card WHERE card.id IN (SELECT value FROM json_each(?)) AND ${starred ? `NOT ${STARRED}` : STARRED} ORDER BY card.id`,
    [JSON.stringify(cardIds)],
  );
  const ids = was.map((c) => c.id);
  await store.run("UPDATE card SET flags = ? WHERE id IN (SELECT value FROM json_each(?))", [starred ? STAR_FLAG : 0, JSON.stringify(ids)]);
  return {
    ids,
    async undo() {
      // One statement for each old number. The note too: after a delete, a new card can take the id.
      await store.batch([...new Set(was.map((c) => c.flags))].map((flags) => ({
        sql: "UPDATE card SET flags = ? WHERE (id, note_id) IN (SELECT value ->> 0, value ->> 1 FROM json_each(?))",
        params: [flags, JSON.stringify(was.filter((c) => c.flags === flags).map((c) => [c.id, c.note_id]))],
      })));
    },
  };
}

/** The tags of the notes of these cards, and how many other cards have one of those notes. */
export async function tagsOf(store: Store, cardIds: number[]): Promise<{ tags: string[]; others: number }> {
  const ids = JSON.stringify(cardIds);
  const notes = "SELECT note_id FROM card WHERE id IN (SELECT value FROM json_each(?))";
  const rows = await store.all<{ tags: string }>(`SELECT DISTINCT tags FROM note WHERE id IN (${notes}) AND tags != '[]'`, [ids]);
  const [{ others }] = await store.all<{ others: number }>(
    `SELECT COUNT(*) AS others FROM card WHERE note_id IN (${notes}) AND id NOT IN (SELECT value FROM json_each(?))`,
    [ids, ids],
  );
  return { tags: parseTags(rows.flatMap((r) => JSON.parse(r.tags) as string[]).join(" ")), others };
}

/** Tags that were just added or removed: `count` is the cards of the given ones that changed. */
export type TaggedCards = { count: number; undo(): Promise<void> };

/** Adds and removes tags on the notes of these cards, so their partners change too. A note that changes is an edit. */
export async function changeTags(store: Store, cardIds: number[], { add = [], remove = [] }: { add?: string[]; remove?: string[] }, now: number): Promise<TaggedCards> {
  const adding = await spellTags(store, parseTags(add.join(" ")));
  const removing = new Set(remove.map(tagKey));
  const rows = await store.all<{ id: number; tags: string; mod: number; cards: number }>(
    "SELECT note.id, note.tags, note.mod, COUNT(*) AS cards FROM card JOIN note ON note.id = card.note_id WHERE card.id IN (SELECT value FROM json_each(?)) GROUP BY note.id",
    [JSON.stringify(cardIds)],
  );
  const changed = rows.flatMap((note) => {
    const old = parseTags((JSON.parse(note.tags) as string[]).join(" "));
    // A tag that the note has keeps its spelling: `parseTags` takes the first.
    const tags = parseTags([...old, ...adding].join(" ")).filter((t) => !removing.has(tagKey(t)));
    return JSON.stringify(tags) === JSON.stringify(old) ? [] : [{ ...note, to: JSON.stringify(tags) }];
  });
  /** Writes `tags` and `mod` over the notes that still hold `from`. One statement, for any number of notes. */
  const write = (list: [id: number, from: string, tags: string, mod: number][]) =>
    store.run(
      `UPDATE note SET tags = j.value ->> 2, mod = j.value ->> 3 FROM json_each(?) AS j WHERE note.id = j.value ->> 0 AND note.tags = j.value ->> 1`,
      [JSON.stringify(list)],
    );
  await write(changed.map((n) => [n.id, n.tags, n.to, now]));
  return {
    count: changed.reduce((sum, n) => sum + n.cards, 0),
    undo: () => write(changed.map((n) => [n.id, n.to, n.tags, n.mod])),
  };
}
