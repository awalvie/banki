import { Button as RACButton } from "react-aria-components";
import { Band } from "./Band";
import { DeckMenu } from "./deck-menu";
import { useEngine } from "./engine-context";
import { go } from "./route";

/** The deck route until the Deck screen is built. It shows the title and the ⋯ menu. */
export function DeckPage({ id }: { id: number }) {
  const { decks, status } = useEngine();
  const deck = decks.find((d) => d.id === id);
  if (status === "loading") return null;
  if (!deck) {
    return (
      <main className="bk-page">
        <section className="bk-empty">
          <h1 className="bk-h2">That deck isn't here.</h1>
          <RACButton className="bk-textlink" onPress={() => go("/decks")}>Back to decks</RACButton>
        </section>
      </main>
    );
  }
  return (
    <Band cover={deck.cover}>
      <div className="bk-band-menu"><DeckMenu deck={deck} onDeleted={() => go("/decks")} /></div>
      <h1 className="bk-h1"><span aria-hidden="true">{deck.emoji} </span>{deck.name}</h1>
    </Band>
  );
}
