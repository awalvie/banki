import type { FlatDeck } from "../engine";
import { pathLabel } from "./format";
import type { Route } from "./route";
import type { ThemePref } from "./theme";

/** What a command does. */
export type Action = { kind: "go"; route: Route } | { kind: "theme" } | { kind: "shortcuts" } | { kind: "backup" } | { kind: "install" } | { kind: "account" } | { kind: "export"; deck: { id: number; name: string } };

export type CommandGroup = "decks" | "do" | "cards";

/** The heading of each group in the command menu, in order. */
export const GROUP_HEADINGS: Record<CommandGroup, string> = { decks: "Go to a deck", do: "Do", cards: "Cards" };

export type MenuCommand = {
  id: string;
  label: string;
  group: CommandGroup;
  /** A command with no action is shown off. */
  action?: Action;
  /** Small text at the end of the row. */
  note?: string;
  /** Extra words that find the command. */
  keywords?: string[];
};

const THEME_NAME: Record<ThemePref, string> = { system: "System", light: "Light", dark: "Dark" };

/**
 * How well a command matches what you typed. Each word you type must be in its words as it is, not as scattered letters.
 * 1: each one starts a word. 0.5: one is inside a word. 0: no match.
 */
export function matchScore(search: string, words: string[]): number {
  const text = words.join(" ").toLocaleLowerCase();
  let score = 1;
  for (const term of search.toLocaleLowerCase().split(/\s+/).filter(Boolean)) {
    if (!text.includes(term)) return 0;
    if (!new RegExp(`(^|[^\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(text)) score = 0.5;
  }
  return score;
}

/** The deck the command menu works on: the one on screen, or on Decks the one with focus. Nowhere else has one. */
export function currentDeckId(route: Route, focused: number | null): number | null {
  if (route.name === "deck" || route.name === "review") return route.id;
  if (route.name === "progress") return route.id ?? null;
  if (route.name === "list") return route.deck ?? null;
  return route.name === "decks" ? focused : null;
}

/**
 * The commands in the command menu.
 * "Add card" goes to the deck in `targetId`, else to the first deck. "Export" is only for the deck in `targetId`.
 */
export function buildCommands({ decks, targetId, theme, canInstall = false, account }: { decks: FlatDeck[]; targetId: number | null; theme: ThemePref; /** The browser offers to install banki. */ canInstall?: boolean; /** What the way to sync is called. Not set: banki has no sync here. */ account?: "Sign in" | "Sign in again" | "Sync" }): MenuCommand[] {
  const goTo: MenuCommand[] = decks.map((d) => ({
    id: `deck-${d.id}`,
    label: `${d.emoji} ${pathLabel(d.path)}`,
    group: "decks",
    action: { kind: "go", route: { name: "deck", id: d.id } },
  }));
  const current = decks.find((d) => d.id === targetId);
  const addTo = decks.find((d) => d.id === targetId) ?? decks[0];
  const todo: MenuCommand[] = [
    { id: "import", label: "Import from Anki", group: "do", action: { kind: "go", route: { name: "import" } } },
    { id: "progress", label: "Progress", group: "do", keywords: ["stats", "statistics"], action: { kind: "go", route: { name: "progress" } } },
    ...(current
      ? [{ id: "deck-progress", label: `Progress of ${pathLabel(current.path)}`, group: "do", keywords: ["stats", "statistics"], action: { kind: "go", route: { name: "progress", id: current.id } } } satisfies MenuCommand]
      : []),
    ...(addTo
      ? [{ id: "add-card", label: `Add card to ${pathLabel(addTo.path)}`, group: "do", keywords: ["new", "card"], action: { kind: "go", route: { name: "deck", id: addTo.id, card: "new" } } } satisfies MenuCommand]
      : []),
    ...(current
      ? [{ id: "import-to", label: `Import to ${pathLabel(current.path)}`, group: "do", keywords: ["add", "words", "list", "csv", "paste"], action: { kind: "go", route: { name: "list", deck: current.id } } } satisfies MenuCommand]
      : []),
    ...(current
      ? [{ id: "export", label: `Export ${pathLabel(current.path)} to Anki`, group: "do", keywords: ["apkg", "download", "save"], action: { kind: "export", deck: { id: current.id, name: current.name } } } satisfies MenuCommand]
      : []),
    { id: "backup", label: "Back up", group: "do", keywords: ["backup", "save", "restore", "export"], action: { kind: "backup" } },
    ...(account ? [{ id: "account", label: account, group: "do", keywords: ["sync", "login", "account", "password", "sign out"], action: { kind: "account" } } satisfies MenuCommand] : []),
    { id: "settings", label: "Settings", group: "do", keywords: ["options", "about", "day", "sound", "new cards", "remember"], action: { kind: "go", route: { name: "settings" } } },
    { id: "theme", label: "Change theme", group: "do", keywords: ["dark", "light"], note: THEME_NAME[theme], action: { kind: "theme" } },
    { id: "shortcuts", label: "Keyboard shortcuts", group: "do", keywords: ["keys"], action: { kind: "shortcuts" } },
    ...(canInstall ? [{ id: "install", label: "Install banki", group: "do", keywords: ["app", "offline", "home screen"], action: { kind: "install" } } satisfies MenuCommand] : []),
  ];
  return [...goTo, ...todo];
}
