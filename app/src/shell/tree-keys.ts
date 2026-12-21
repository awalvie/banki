/**
 * Left and Right must not move focus into the row's buttons, as they do in a GridList by default: Right opens the deck.
 * Tree passes this prop on to the list hook, but its types do not list it, so `tree-keys.test.ts` pins that it works.
 */
export const TAB_NAVIGATION: { keyboardNavigationBehavior: "tab" } = { keyboardNavigationBehavior: "tab" };

/**
 * Letters are screen keys (S, N), so a list must not jump to the row that starts with the letter.
 * Tree and GridList pass this on to the collection hook, but Tree's types do not list it. Table drops it (see `deck.tsx`).
 */
export const NO_TYPE_AHEAD: { disallowTypeAhead: true } = { disallowTypeAhead: true };
