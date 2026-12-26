import { BLANK_KEYS } from "./blanks";
import { DECK_KEYS } from "./deck";
import { DECKS_KEYS } from "./decks";
import { DONE_KEYS } from "./done";
import { EDITOR_KEYS } from "./editor";
import { IMPORT_KEYS } from "./import";
import { defineKeys, keyRows } from "./keys";
import { LIST_KEYS } from "./list";
import { PICTURE_KEYS } from "./occlusion-editor";
import { PRINT_KEYS } from "./print";
import { PROGRESS_KEYS } from "./progress";
import { REVIEW_KEYS } from "./review";
import type { Route } from "./route";
import { SETTINGS_KEYS } from "./settings";

export const EVERYWHERE_KEYS = defineKeys("Everywhere", [["Ctrl+k", ["Ctrl+K", "Command menu"]], ["?", ["?", "This list"]]]);

/** Every key, grouped by screen. Each screen names its own keys next to its handlers. */
export const SHORTCUTS = [EVERYWHERE_KEYS, DECKS_KEYS, DECK_KEYS, PROGRESS_KEYS, REVIEW_KEYS, DONE_KEYS, EDITOR_KEYS, BLANK_KEYS, PICTURE_KEYS, IMPORT_KEYS, LIST_KEYS, PRINT_KEYS, SETTINGS_KEYS].map(
  (k) => [k.group, keyRows(k)] as [group: string, rows: [key: string, does: string][]],
);

/** The group of a screen in the list. Print and Settings have only Esc, so there the list shows every screen. */
const GROUP_OF: Record<Route["name"], string | null> = {
  decks: DECKS_KEYS.group, deck: DECK_KEYS.group, progress: PROGRESS_KEYS.group, review: REVIEW_KEYS.group, done: DONE_KEYS.group,
  import: IMPORT_KEYS.group, imported: IMPORT_KEYS.group, list: LIST_KEYS.group, print: null, settings: null,
};
export const shortcutsHere = (route: Route) => GROUP_OF[route.name];
