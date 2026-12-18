/**
 * Left and Right must not move focus into the row's buttons, as they do in a GridList by default: Right opens the deck.
 * Tree passes this prop on to the list hook, but its types do not list it, so `tree-keys.test.ts` pins that it works.
 */
export const TAB_NAVIGATION: { keyboardNavigationBehavior: "tab" } = { keyboardNavigationBehavior: "tab" };
