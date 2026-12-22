/*
 * Make and change fill-the-blank notes (ADR 0016). A card made here is a note of Anki's own Cloze type, the same
 * as an imported one. An imported cloze note keeps its own type: only the fields that changed are written.
 */
import { blankNumbers } from "./cloze-edit";
import { CLOZE_TYPE } from "./cloze-type";
import { uuid } from "./crypto";
import { decodeKeptNoteType, keptNoteTypeText, type KeptNoteType } from "./kept-note-type";
import { pictureStatements, type NewPicture } from "./media";
import { noteRow, writeNoteCards, type CardContext } from "./note-cards";
import { IMAGE_OCCLUSION_KIND } from "./occlusion-type";
import { parseTags, spellTags } from "./organise";
import type { Store } from "./store";
import { parseTemplate, type TemplateNode } from "./template";

/** A field that the card shows: its place in the note, its name, its stored HTML, and whether it can have blanks. */
export type ClozeField = { at: number; name: string; value: string; cloze: boolean };

/** What an editor of a fill-the-blank card works on. `numbers` are the blanks that have a card, `number` is that of this card. */
export type ClozeNote = { fields: ClozeField[]; numbers: number[]; number: number };

export type NewCloze = { text: string; extra?: string; tags?: string[] };

/** `fields`: each changed field by its place. */
export type ClozeChange = { fields: { at: number; value: string }[]; tags?: string[] };

export const NO_BLANKS = "Hide at least one word.";

/** Anki makes no card past this number (`rslib/src/notetype/cardgen.rs`, `new_cards_required_cloze`). */
const MAX_NUMBER = 500;

const SOURCE = keptNoteTypeText(CLOZE_TYPE);

const noteTags = async (store: Store, tags: string[]) => JSON.stringify(await spellTags(store, parseTags(tags.join(" "))));

const numbersIn = (values: string[]) => blankNumbers(values).filter((n) => n <= MAX_NUMBER);

/** Writes a note and one card per blank. Gives the note's guid. */
export async function addCloze({ store, now, insertCard }: CardContext, deckId: number, { text, extra = "", tags = [] }: NewCloze, pictures: NewPicture[]): Promise<string> {
  const numbers = numbersIn([text]);
  if (numbers.length === 0) throw new Error(NO_BLANKS);
  const guid = uuid();
  const fields = [text.trim(), extra.trim()];
  const card = {
    guid, kind: "cloze", fields: JSON.stringify(fields), field_names: JSON.stringify(CLOZE_TYPE.fields), tags: await noteTags(store, tags), mod: now,
    source: SOURCE, note_id: null, card_id: null, deck_id: deckId, state: "new", due: null, created_at: now,
  };
  await store.batch([...pictureStatements(pictures, fields), ...numbers.map((n) => insertCard({ ...card, ord: n - 1 }))]);
  return guid;
}

/** The fields the templates name, and which of them they read with the `cloze` filter. */
function shownFields(type: KeptNoteType, names: string[]): Map<number, boolean> {
  const found = new Map<number, boolean>();
  const walk = (nodes: TemplateNode[]) => {
    for (const node of nodes) {
      if (node.type === "if") walk(node.children);
      if (node.type !== "field") continue;
      const at = names.indexOf(node.name);
      if (at >= 0) found.set(at, found.get(at) === true || node.filters.some((f) => f === "cloze" || f === "type-cloze"));
    }
  };
  for (const t of type.templates) for (const side of [t.front, t.back]) walk(parseTemplate(side) ?? []);
  return found;
}

/** The note of a card, when it is a cloze note with text. A picture card is not one. */
async function noteOf(store: Store, cardId: number) {
  const row = await noteRow(store, cardId);
  if (!row?.source) return null;
  const type = decodeKeptNoteType(row.source);
  if (type.kind !== "cloze" || type.originalStockKind === IMAGE_OCCLUSION_KIND) return null;
  return { row, type, names: JSON.parse(row.field_names) as string[], values: JSON.parse(row.fields) as string[] };
}

export async function clozeNote(store: Store, cardId: number): Promise<ClozeNote | null> {
  const note = await noteOf(store, cardId);
  if (!note) return null;
  const shown = shownFields(note.type, note.names);
  const fields = note.names.flatMap((name, at) => (shown.has(at) ? [{ at, name, value: note.values[at] ?? "", cloze: shown.get(at)! }] : []));
  if (!fields.some((f) => f.cloze)) return null;
  const cards = await store.all<{ id: number; ord: number }>("SELECT id, ord FROM card WHERE note_id = ? ORDER BY ord", [note.row.note_id]);
  return { fields, numbers: cards.map((c) => c.ord + 1), number: cards.find((c) => c.id === cardId)!.ord + 1 };
}

/** Writes the changed fields of a cloze note and keeps one card per blank (see `writeNoteCards`). `pictures`: new files. */
export async function editCloze(context: CardContext, cardId: number, change: ClozeChange, pictures: NewPicture[]) {
  const { store } = context;
  const note = await noteOf(store, cardId);
  if (!note) throw new Error("That card is not a fill-the-blank card.");
  const next = [...note.values];
  for (const { at, value } of change.fields) if (at >= 0 && at < next.length) next[at] = value.trim();
  const numbers = numbersIn(next);
  if (numbers.length === 0) throw new Error(NO_BLANKS);
  const tags = change.tags === undefined ? note.row.tags : await noteTags(store, change.tags);
  return writeNoteCards(context, note.row, next, tags, numbersIn(note.values), numbers, pictureStatements(pictures, change.fields.map((f) => f.value)));
}
