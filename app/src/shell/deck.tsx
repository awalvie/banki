import { useEffect, useRef, useState } from "react";
import {
  Button as RACButton, Cell, Column, GridList, GridListItem, Input, Row, SearchField, Table, TableBody, TableHeader,
} from "react-aria-components";
import { Button } from "../components/Button";
import type { Card } from "../engine";
import { Band } from "./Band";
import { DeckMenu } from "./deck-menu";
import { CardEditor } from "./editor";
import { useEngine } from "./engine-context";
import { formatCount, nextReview } from "./format";
import { useKeys } from "./keys";
import { useNarrow } from "./media";
import { go, replace } from "./route";
import "./deck.css";

const openCard = (deckId: number, cardId: number) => go(`/deck/${deckId}/card/${cardId}`);

/** The editor for a card that is already there. It waits for the card, and leaves if the card is gone. */
function EditCard({ deckId, cardId }: { deckId: number; cardId: number }) {
  const { cards } = useEngine();
  const [card, setCard] = useState<Card | null>(null);
  const close = () => replace(`/deck/${deckId}`);

  useEffect(() => {
    let live = true;
    cards?.get(cardId).then((found) => {
      if (!live) return;
      if (found && found.deckId === deckId) setCard(found);
      else replace(`/deck/${deckId}`);
    }, (e) => console.error(e));
    return () => { live = false; };
  }, [cards, cardId, deckId]);

  return card ? <CardEditor deckId={deckId} card={card} onClose={close} /> : null;
}

export function DeckScreen({ id, editing }: { id: number; editing?: "new" | number }) {
  const { decks, status, cards } = useEngine();
  const narrow = useNarrow();
  const deck = decks.find((d) => d.id === id);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Card[] | null>(null);
  const search = useRef<HTMLInputElement>(null);

  // `decks` changes after every card write, so the table refreshes with it.
  useEffect(() => {
    let live = true;
    cards?.list(id, query).then((found) => live && setRows(found), (e) => console.error(e));
    return () => { live = false; };
  }, [cards, id, query, decks]);

  useKeys({
    "/": (e) => { e.preventDefault(); search.current?.focus(); },
    s: () => go(`/review/${id}`),
    n: () => go(`/deck/${id}/add`),
    Escape: () => (query ? setQuery("") : go("/decks")),
  });

  if (status === "loading") return null;
  if (!deck) {
    return (
      <main className="bk-page">
        <section className="bk-empty">
          <h1 className="bk-h2">That deck isn't here.</h1>
          <p><a className="bk-textlink" href="#/decks">Back to decks</a></p>
        </section>
      </main>
    );
  }

  const now = Date.now();
  const closeEditor = () => replace(`/deck/${id}`);

  return (
    <>
      <Band cover={deck.cover} tall>
        <a className="bk-back" href="#/decks">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
          Decks
        </a>
        <div className="bk-band-menu"><DeckMenu deck={deck} onDeleted={() => go("/decks")} /></div>
        <div className="bk-deck-title">
          <span className="bk-deck-emoji" aria-hidden="true">{deck.emoji}</span>
          <h1 className="bk-h1">{deck.name}</h1>
          <p className="bk-sub">{formatCount(deck.cards)} cards · {deck.due} due</p>
        </div>
      </Band>
      <main className="bk-page">
        {deck.cards === 0 ? (
          <section className="bk-empty">
            <h2 className="bk-h2">No cards yet.</h2>
            <Button onPress={() => go(`/deck/${id}/add`)}>Add card</Button>
          </section>
        ) : (
          <>
            <div className="bk-bar">
              <SearchField className="bk-search" value={query} onChange={setQuery} aria-label="Search cards">
                <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M13.5 13.5L17 17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                <Input ref={search} placeholder="Search cards" />
                <RACButton className="bk-search-clear" aria-label="Clear search">
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
                </RACButton>
              </SearchField>
              <Button size="sm" variant="secondary" onPress={() => go(`/deck/${id}/add`)}>Add card</Button>
              <Button size="sm" onPress={() => go(`/review/${id}`)}>Study</Button>
            </div>

            {rows === null ? null : rows.length === 0 ? (
              <section className="bk-empty is-plain">
                <h2 className="bk-h2">No cards match ‘{query.trim()}’.</h2>
                <Button variant="secondary" onPress={() => setQuery("")}>Clear search</Button>
              </section>
            ) : (
              <>
                {narrow ? (
                  <GridList aria-label="Cards" className="bk-cardlist" onAction={(key) => openCard(id, Number(key))}>
                    {rows.map((c) => (
                      <GridListItem key={c.id} id={c.id} textValue={c.front} className="bk-cardrow">
                        <span className="bk-cr-front">{c.front}</span>
                        <span className="bk-cr-back">{c.back}</span>
                        <span className="bk-cr-next">{nextReview(c, now)}</span>
                      </GridListItem>
                    ))}
                  </GridList>
                ) : (
                  <Table aria-label="Cards" className="bk-table" onRowAction={(key) => openCard(id, Number(key))}>
                    <TableHeader>
                      <Column isRowHeader>Front</Column>
                      <Column>Back</Column>
                      <Column className="bk-th-next">Next review</Column>
                    </TableHeader>
                    <TableBody items={rows}>
                      {(c) => (
                        <Row id={c.id} className="bk-tr">
                          <Cell className="bk-td bk-td-front">{c.front}</Cell>
                          <Cell className="bk-td">{c.back}</Cell>
                          <Cell className="bk-td bk-td-next">{nextReview(c, now)}</Cell>
                        </Row>
                      )}
                    </TableBody>
                  </Table>
                )}
                <p className="bk-count">{formatCount(rows.length)} of {formatCount(deck.cards)} cards</p>
              </>
            )}
          </>
        )}

        {editing === "new" && <CardEditor deckId={id} onClose={closeEditor} />}
        {typeof editing === "number" && <EditCard deckId={id} cardId={editing} />}
      </main>
    </>
  );
}
