import { createContext, useContext, useRef, type MutableRefObject, type ReactNode } from "react";

/** Gives the id of the deck whose row has focus. Decks sets it while it is on screen. */
type Focused = MutableRefObject<(() => number | null) | null>;

/** The deck with focus on Decks, or null: nothing has focus, or Decks is not on screen. */
export const focusedDeckId = (focused: Focused) => focused.current?.() ?? null;

const FocusedDeckContext = createContext<Focused | null>(null);

/** Lets the command menu read the focused deck when it opens, before focus moves away. */
export function FocusedDeckProvider({ children }: { children: ReactNode }) {
  const focused = useRef<(() => number | null) | null>(null);
  return <FocusedDeckContext.Provider value={focused}>{children}</FocusedDeckContext.Provider>;
}

export function useFocusedDeck(): Focused {
  const value = useContext(FocusedDeckContext);
  if (!value) throw new Error("useFocusedDeck needs a FocusedDeckProvider");
  return value;
}
