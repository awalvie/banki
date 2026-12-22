import { useEffect, useState } from "react";
import type { Card } from "../engine";
import { useEngine } from "./engine-context";
import { href } from "./route";
import "./tools.css";

/** After the last key, this long before banki looks. */
const WAIT_MS = 400;

/**
 * One quiet line when a card of the deck or its sub-decks has this front already. It never blocks Save.
 * `field` is the front as it would be stored. A screen reader says the line when it has time.
 */
export function AlreadyHere({ deckId, cardId, field, onOpen }: { deckId: number; cardId?: number; field: string; onOpen: (card: Card) => void }) {
  const { engine, changes } = useEngine();
  const [found, setFound] = useState<{ deckId: number; field: string; card: Card } | null>(null);
  useEffect(() => {
    if (!engine) return;
    let live = true;
    const timer = setTimeout(() => {
      engine.sameFront(deckId, field, cardId).then((card) => live && setFound(card && { deckId, field, card }), (e) => console.error(e));
    }, WAIT_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [engine, deckId, cardId, field, changes]);
  // What was found for other text is not said.
  const card = found && found.deckId === deckId && found.field === field ? found.card : null;
  return (
    <div className="bk-same" role="status">
      {card && (
        <a href={href({ name: "deck", id: card.deckId, card: card.id })} onClick={(e) => {
          e.preventDefault();
          onOpen(card);
        }}>Already in this deck</a>
      )}
    </div>
  );
}
