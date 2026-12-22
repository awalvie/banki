/*
 * Make and change image occlusion notes (ADR 0009). A picture card made in banki is a note of Anki's own type,
 * the same as an imported one, so it shows, moves and exports the same way. The stored kind is "other", as an
 * import writes it, so "Update it" matches the two.
 */
import { mediaNamesIn } from "./apkg/media";
import { uuid } from "./crypto";
import { decodeKeptNoteType, keptNoteTypeText, type KeptNoteType } from "./kept-note-type";
import { pictureStatements, type NewPicture } from "./media";
import { parseTags, spellTags } from "./organise";
import { cardNumbers, readMasks, writeMasks, type Mask } from "./occlusion";
import { IMAGE_OCCLUSION_KIND, occlusionFields, OCCLUSION_TYPE } from "./occlusion-type";
import { noteRow, writeNoteCards, type CardContext } from "./note-cards";
import type { Store } from "./store";

/** What an editor of a picture card works on. `header` and `extra` are stored field text (HTML). */
export type OcclusionNote = {
  /** The `<img>` tag of the picture. */
  image: string;
  masks: Mask[];
  /** null: the note type has no such field. */
  header: string | null;
  extra: string | null;
};

export type NewOcclusion = {
  /** The name of a stored picture, or of one in `pictures`. */
  image: string;
  masks: Mask[];
  header?: string;
  extra?: string;
  tags?: string[];
};

export type OcclusionChange = { masks: Mask[]; header?: string; extra?: string; tags?: string[] };

/** The note type of a picture card made here, as `note.source` holds it. One text, so all of them share it. */
const SOURCE = keptNoteTypeText(OCCLUSION_TYPE);

export const NO_BOXES = "Draw at least one box.";

/** Tags as the note holds them. */
const noteTags = async (store: Store, tags: string[]) => JSON.stringify(await spellTags(store, parseTags(tags.join(" "))));

/** Writes a note and one card per box. Gives the note's guid. */
export async function addOcclusion({ store, now, insertCard }: CardContext, deckId: number, { image, masks, header = "", extra = "", tags = [] }: NewOcclusion, pictures: NewPicture[]): Promise<string> {
  const numbers = cardNumbers(masks);
  if (numbers.length === 0) throw new Error(NO_BOXES);
  const tag = `<img src="${image}">`;
  if (mediaNamesIn(tag)[0] !== image) throw new Error("That is not a picture name.");
  const guid = uuid();
  const fields = [writeMasks(masks), tag, header, extra, ""];
  const card = {
    guid, kind: "other", fields: JSON.stringify(fields), field_names: JSON.stringify(OCCLUSION_TYPE.fields), tags: await noteTags(store, tags), mod: now,
    source: SOURCE, note_id: null, card_id: null, deck_id: deckId, state: "new", due: null, created_at: now,
  };
  await store.batch([...pictureStatements(pictures, fields), ...numbers.map((n) => insertCard({ ...card, ord: n - 1 }))]);
  return guid;
}

/** The note of a card, when it is a picture note banki can edit. */
async function noteOf(store: Store, cardId: number) {
  const row = await noteRow(store, cardId);
  if (!row?.source) return null;
  const type: KeptNoteType = decodeKeptNoteType(row.source);
  if (type.originalStockKind !== IMAGE_OCCLUSION_KIND || type.kind !== "cloze") return null;
  const at = occlusionFields({ fields: JSON.parse(row.field_names), templates: type.templates });
  const values: string[] = JSON.parse(row.fields);
  return { row, at, values };
}

export async function occlusionNote(store: Store, cardId: number): Promise<OcclusionNote | null> {
  const note = await noteOf(store, cardId);
  if (!note) return null;
  const { at, values } = note;
  const field = (i: number | undefined) => (i === undefined ? null : (values[i] ?? ""));
  return { image: values[at.image] ?? "", masks: readMasks(values[at.occlusion] ?? ""), header: field(at.header[0]), extra: field(at.extra[0]) };
}

/** Writes the boxes and the words of a picture note, and keeps one card per box (see `writeNoteCards`). */
export async function editOcclusion(context: CardContext, cardId: number, change: OcclusionChange) {
  const { store } = context;
  const note = await noteOf(store, cardId);
  if (!note) throw new Error("That card is not a picture card.");
  const { row, at, values } = note;
  const numbers = cardNumbers(change.masks);
  if (numbers.length === 0) throw new Error(NO_BOXES);
  const was = cardNumbers(readMasks(values[at.occlusion] ?? ""));
  const next = [...values];
  next[at.occlusion] = writeMasks(change.masks);
  if (change.header !== undefined && at.header.length > 0) next[at.header[0]] = change.header;
  if (change.extra !== undefined && at.extra.length > 0) next[at.extra[0]] = change.extra;
  const tags = change.tags === undefined ? row.tags : await noteTags(store, change.tags);
  return writeNoteCards(context, row, next, tags, was, numbers);
}
