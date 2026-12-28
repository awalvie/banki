/**
 * The list on the "Paste a list" screen. It lives outside the screen, so Esc or another screen does not
 * lose what you pasted, and a file dropped anywhere can fill it.
 */
import { useSyncExternalStore } from "react";
import { decodeList } from "../engine";

export type ListDraft = {
  text: string;
  /** The name of the file the text came from, "" for a paste. */
  file: string;
  /** Why the last file did not open. */
  failed: string | null;
  swapped: boolean;
  /** The deck to add to. null for a new one. */
  deck: number | null;
  /** The new deck's name. null while you have not typed one. */
  name: string | null;
};

const EMPTY: ListDraft = { text: "", file: "", failed: null, swapped: false, deck: null, name: null };
/** About 20,000 lines. A longer text makes the field slow. */
const MAX_LIST_BYTES = 2 * 1024 * 1024;

let draft = EMPTY;
const listeners = new Set<() => void>();

export function setDraft(change: Partial<ListDraft>) {
  draft = { ...draft, ...change };
  listeners.forEach((l) => l());
}

export const clearDraft = () => setDraft(EMPTY);

export const useDraft = () =>
  useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => void listeners.delete(onChange);
    },
    () => draft,
  );

export const isListFile = (name: string) => /\.(csv|tsv|txt)$/i.test(name);

/** Puts a file's text in the list, as a new list. The deck you chose stays. */
export async function openListFile(file: File) {
  const fresh = { ...EMPTY, deck: draft.deck };
  if (file.size > MAX_LIST_BYTES) return setDraft({ ...fresh, failed: "This file is too big for a list. Split it in two." });
  const text = decodeList(new Uint8Array(await file.arrayBuffer()));
  setDraft(text === null ? { ...fresh, failed: "This file isn't text. Save your sheet as CSV and open that." } : { ...fresh, text, file: file.name });
}
