import { Button } from "../components/Button";
import { Band } from "./Band";
import { go } from "./route";

/** A link to a deck that is deleted: the band of Decks and the layout of its other empty states. */
export function DeckGone() {
  return (
    <>
      <Band cover="sun"><h1 className="bk-h1">Decks</h1></Band>
      <main className="bk-page is-empty">
        <section className="bk-empty">
          <h2 className="bk-h2">That deck isn't here.</h2>
          <div className="bk-actions"><Button onPress={() => go({ name: "decks" })}>Back to decks</Button></div>
        </section>
      </main>
    </>
  );
}
