import { useRef, useState } from "react";
import { Button as RACButton, GridList, GridListItem } from "react-aria-components";
import { Button } from "../components/Button";
import type { Deck } from "../engine";
import { Band } from "./Band";
import { NameDialog } from "./dialogs";
import { useEngine } from "./engine-context";
import { IconPencil } from "./icons";
import { useKeys } from "./keys";
import { go, href } from "./route";
import { useStudy } from "./study";

export function Decks() {
  const { decks, status, mode, change } = useEngine();
  const study = useStudy();
  const [naming, setNaming] = useState(false);
  const ready = status === "ready";
  const dueToday = decks.reduce((n, d) => n + d.due, 0);

  // The deck whose row has focus. Right arrow opens it.
  const focusedDeck = useRef<number | null>(null);
  useKeys({
    i: () => go({ name: "import" }),
    ArrowRight: () => focusedDeck.current !== null && go({ name: "deck", id: focusedDeck.current }),
    n: () => focusedDeck.current !== null && go({ name: "deck", id: focusedDeck.current, card: "new" }),
  });

  return (
    <>
      <Band cover="sun">
        <h1 className="bk-h1">Decks</h1>
        {ready && decks.length > 0 && (
          <p className="bk-sub">{dueToday > 0 ? `${dueToday} cards due today` : "Nothing due today."}</p>
        )}
      </Band>
      <main className="bk-page">
        {mode === "memory" && <p className="bk-note">Decks aren't saved in this window.</p>}
        {status === "error" ? (
          <section className="bk-empty">
            <h2 className="bk-h2">banki couldn't open your decks.</h2>
          </section>
        ) : ready && decks.length === 0 ? (
          <section className="bk-empty">
            <h2 className="bk-h2">No decks yet.</h2>
            <p className="bk-sub">Bring your Anki decks over, progress and all.</p>
            <div className="bk-actions is-center">
              <Button onPress={() => go({ name: "import" })}>Import from Anki</Button>
              <Button variant="secondary" onPress={() => setNaming(true)}>Start a new deck</Button>
            </div>
          </section>
        ) : ready ? (
          <>
            <GridList aria-label="Decks" className="bk-rows" keyboardNavigationBehavior="tab">
              {decks.map((d) => <DeckRow key={d.id} deck={d} onStudy={() => void study(d.id)} onFocusChange={(on) => { focusedDeck.current = on ? d.id : null; }} />)}
            </GridList>
            <RACButton className="bk-new-row" onPress={() => setNaming(true)}>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" fill="none" /></svg>
              New deck
            </RACButton>
          </>
        ) : null}

        {naming && (
          <NameDialog title="New deck" cta="Create" onClose={() => setNaming(false)} onSave={async (name) => {
            const deck = await change((e) => e.createDeck(name));
            setNaming(false);
            go({ name: "deck", id: deck.id });
          }} />
        )}
      </main>
    </>
  );
}

/** Up and Down move between rows. Enter or a click studies. Right arrow opens the deck. N adds a card to it. */
function DeckRow({ deck, onStudy, onFocusChange }: { deck: Deck; onStudy: () => void; onFocusChange: (on: boolean) => void }) {
  return (
    <GridListItem
      id={deck.id}
      textValue={deck.name}
      className="bk-row"
      onAction={onStudy}
      onFocus={() => onFocusChange(true)}
      onBlur={() => onFocusChange(false)}
    >
      <div className="bk-row-body">
        <span className="bk-emoji" aria-hidden="true">{deck.emoji}</span>
        <div className="bk-row-text">
          <a className="bk-row-name" href={href({ name: "deck", id: deck.id })}>{deck.name}</a>
          <span className="bk-row-counts">
            {deck.due > 0 ? <b className="bk-due">{deck.due} due</b> : <span className="bk-nodue">Nothing due</span>}
            {deck.new > 0 && <span className="bk-new">{deck.new} new</span>}
          </span>
        </div>
      </div>
      <div className="bk-row-actions">
        <Button size="sm" onPress={onStudy}>Study</Button>
        <RACButton className="bk-icon" aria-label={`Edit ${deck.name}`} onPress={() => go({ name: "deck", id: deck.id })}><IconPencil /></RACButton>
      </div>
    </GridListItem>
  );
}
