import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import {
  Button as RACButton, Cell, Column, GridList, GridListItem, Input, Row, SearchField, Table, TableBody, TableHeader,
} from "react-aria-components";
import { Button } from "../components/Button";
import type { Card, CardFilter, DeckFilters, DeckNode } from "../engine";
import { Band } from "./Band";
import { FilterChips, stale } from "./card-filters";
import { DeckMenu } from "./deck-menu";
import { previewText } from "./card-html";
import { MoveSheet } from "./deck-picker";
import { CardEditor } from "./editor";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { IconStar } from "./icons";
import { useStar } from "./star";
import { TagsSheet } from "./tags-sheet";
import { cardCount, cardTag, deckLine, formatCount, nextReview, nextReviewText, rowBack, rowFront } from "./format";
import { defineKeys, useKeys } from "./keys";
import { useNarrow } from "./media";
import { go, href, leave } from "./route";
import { SelectBox, SelectionBar, useSelection } from "./selection";
import { useStudy } from "./study";
import { NO_TYPE_AHEAD } from "./tree-keys";
import "./deck.css";

/** Cards read at a time. More come when you scroll to the end. */
const PAGE = 100;
const SEARCH_DELAY_MS = 150;

/** The value, once it has stopped changing for `ms`. */
function useDebounced<T>(value: T, ms: number): T {
  const [later, setLater] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLater(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return later;
}

/**
 * Calls `onNear` when the returned element is within a screen of the bottom of the window. Put it after the list.
 * React Aria's load-more item measures against the whole page when the page scrolls, so it would load every page at once.
 */
function useNearEnd(onNear: () => void, active: boolean) {
  const latest = useRef(onNear);
  latest.current = onNear;
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!node || !active) return;
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && latest.current(), { rootMargin: "0px 0px 100% 0px" });
    watch.observe(node);
    return () => watch.disconnect();
  }, [node, active]);
  return setNode;
}

/** Is `id` the deck or one of the decks below it? */
const within = (deck: DeckNode | undefined, id: number): boolean => !!deck && (deck.id === id || deck.children.some((c) => within(c, id)));

/** The editor for a card that is already there. It waits for the card, and leaves if the card is gone. */
export function EditCard({ deckId, cardId }: { deckId: number; cardId: number }) {
  const { engine, flat } = useEngine();
  const [card, setCard] = useState<Card | null>(null);
  // Once only. A delete closes the editor, and also makes the card gone: two steps back would leave the deck.
  const gone = useRef(false);
  const close = useCallback(() => {
    if (gone.current) return;
    gone.current = true;
    leave({ name: "deck", id: deckId });
  }, [deckId]);

  useEffect(() => {
    let live = true;
    engine?.getCard(cardId).then((found) => {
      if (!live) return;
      // A deck lists the cards of its sub-decks too, so a card may belong to one of them. Never to a parent.
      if (found && within(flat.find((d) => d.id === deckId), found.deckId)) setCard(found);
      else close();
    }, (e) => console.error(e));
    return () => { live = false; };
  }, [engine, flat, cardId, deckId, close]);

  return card ? <CardEditor deckId={deckId} card={card} onClose={close} /> : null;
}

export const DECK_KEYS = defineKeys(
  "Deck",
  [
    ["/", ["/", "Search cards"]], ["s", ["S", "Study"]], ["n", ["N", "Add card"]], ["Ctrl+a", ["Ctrl+A", "Select all cards"]],
    ["f", ["F", "Star card"]], ["m", ["M / Del", "Move or delete selected"]], ["Delete", null], ["Escape", ["Esc", "Clear, then back"]],
  ],
  [["Up / Down", "Move"], ["Enter", "Edit card"], ["Space / Shift+↓", "Select cards"]],
);

/**
 * What the table shows: the cards read so far, how many match in all, what each filter finds in the deck, and
 * how many of the matches "Study these" would take.
 */
type Shown = { cards: Card[]; total: number; found: DeckFilters; these: number };

/** The search and the filters, kept on the history entry, so Back from "Study these" shows the same cards. */
type View = { query: string; filter: CardFilter };
const keptView = (): View | undefined => (history.state as { view?: View } | null)?.view;

const NO_FILTER: CardFilter = {};

const Star = () => <span className="bk-row-star" role="img" aria-label="Starred"><IconStar filled /></span>;

export function DeckScreen({ id, editing }: { id: number; editing?: "new" | number }) {
  const { flat, status, engine, changes, change } = useEngine();
  const study = useStudy();
  const narrow = useNarrow();
  const deck = flat.find((d) => d.id === id);
  const [kept] = useState(keptView);
  const [query, setQuery] = useState(kept?.query ?? "");
  const needle = useDebounced(query, SEARCH_DELAY_MS);
  const [shown, setShown] = useState<Shown | null>(null);
  // With the id of its deck, so a filter does not carry over to another deck.
  const [filtered, setFiltered] = useState<{ id: number; filter: CardFilter }>({ id, filter: kept?.filter ?? NO_FILTER });
  const filter = filtered.id === id ? filtered.filter : NO_FILTER;
  const setFilter = (next: CardFilter) => setFiltered({ id, filter: next });
  const filterKey = JSON.stringify(filter);
  const [loadingMore, setLoadingMore] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  // How many cards a reload reads again, so a change does not throw away the pages you scrolled to.
  const read = useRef({ key: "", count: 0 });

  useEffect(() => {
    if (!engine) return;
    let live = true;
    const key = `${id}|${needle}|${filterKey}`;
    const limit = read.current.key === key ? Math.max(PAGE, read.current.count) : PAGE;
    const narrowed = needle.trim() !== "" || filterKey !== "{}";
    Promise.all([
      engine.listCards(id, needle, { ...filter, limit }),
      engine.countCards(id, needle, filter),
      engine.deckFilters(id),
      narrowed ? engine.countThese(id, needle, filter) : 0,
    ]).then(([cards, total, found, these]) => {
      if (!live) return;
      // The last card of a filter is gone: its chip goes too, so the filter must not stay on.
      const left = stale(filter, found);
      if (left) return setFilter(left);
      read.current = { key, count: cards.length };
      setShown({ cards, total, found, these });
    }, (e) => console.error(e));
    return () => { live = false; };
    // `filter` is `filterKey`.
  }, [engine, id, needle, filterKey, changes]);

  async function loadMore() {
    if (!engine || !shown || loadingMore || shown.cards.length >= shown.total) return;
    setLoadingMore(true);
    try {
      const next = await engine.listCards(id, needle, { ...filter, after: shown.cards.at(-1)?.id, limit: PAGE });
      read.current.count += next.length;
      setShown({ ...shown, cards: [...shown.cards, ...next] });
    } catch (e) {
      console.error(e);
    }
    setLoadingMore(false);
  }

  /** With cards selected, React Aria leaves Enter on a row alone. It still opens the card. */
  const openSelected = (e: KeyboardEvent) => {
    const row = e.target as Element;
    if (e.key === "Enter" && selection.active && row.matches('[role="row"][data-key]')) go({ name: "deck", id, card: Number(row.getAttribute("data-key")) });
  };

  const unpauseAll = async () => {
    try {
      const ids = await change((e) => e.unpauseAll(id));
      toast(`${cardCount(ids.length)} unpaused.`, {
        action: {
          label: "Undo",
          onClick: () => void change((e) => e.setPaused(ids, true)).catch((e) => {
            console.error(e);
            toast.error(failedLine(e, "banki couldn't pause the cards."));
          }),
        },
      });
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't unpause the cards."));
    }
  };

  const firstRow = () => document.querySelector<HTMLElement>('.bk-table tbody [role="row"], .bk-cardlist [role="row"]');
  // The bar goes after an action, and the focus with it. When the list is read again, the first card has it.
  const refocus = useRef(false);
  const selection = useSelection(id, needle, filter, () => { refocus.current = true; });
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const timer = setTimeout(() => firstRow()?.focus(), 50);
    return () => clearTimeout(timer);
  }, [shown]);
  const [moving, setMoving] = useState(false);
  const [tagging, setTagging] = useState(false);
  const star = useStar();
  /** F: the selected cards, else the card of the row in focus. */
  const starKey = () => {
    if (selection.active) return void selection.star();
    const row = document.activeElement?.closest('[role="row"][data-key]');
    const card = shown?.cards.find((c) => c.id === Number(row?.getAttribute("data-key")));
    if (!card) return;
    // With the Starred filter on, the row goes, and the focus with it.
    if (filter.starred) refocus.current = true;
    void star([card.id], !card.starred);
  };

  const studyThese = () => {
    history.replaceState({ ...(history.state as object | null), view: { query: needle, filter } }, "");
    void study(id, { these: { query: needle, filter } });
  };

  const toSearch = () => {
    selection.clear();
    // The search field is not there while cards are selected.
    requestAnimationFrame(() => search.current?.focus());
  };

  const more = shown !== null && shown.cards.length < shown.total;
  const endRef = useNearEnd(loadMore, more && !loadingMore);

  useKeys(DECK_KEYS, {
    "/": toSearch,
    s: () => void study(id),
    n: () => go({ name: "deck", id, card: "new" }),
    // In the search field, Ctrl+A selects the text.
    "Ctrl+a": (e) => {
      if ((e.target as Element).closest('input:not([type="checkbox"]), textarea')) return;
      e.preventDefault();
      void selection.selectAll();
    },
    f: starKey,
    m: () => { if (selection.active) setMoving(true); },
    Delete: () => void selection.remove(),
    Escape: () => (selection.active ? selection.clear() : query ? setQuery("") : go({ name: "decks" })),
  });

  if (status === "loading") return null;
  if (!deck) {
    return (
      <main className="bk-page">
        <section className="bk-empty">
          <h1 className="bk-h2">That deck isn't here.</h1>
          <p><a className="bk-textlink" href={href({ name: "decks" })}>Back to decks</a></p>
        </section>
      </main>
    );
  }

  const now = Date.now();
  const tag = (c: Card) => cardTag(c, now);
  const add = () => go({ name: "deck", id, card: "new" });
  const open = (cardId: number) => go({ name: "deck", id, card: cardId });
  const closeEditor = () => leave({ name: "deck", id });

  return (
    <>
      <Band cover={deck.cover}>
        <a className="bk-back" href={href({ name: "decks" })}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
          Decks
        </a>
        <div className="bk-band-menu"><DeckMenu deck={deck} onDeleted={() => go({ name: "decks" })} /></div>
        <div className="bk-deck-title">
          <span className="bk-deck-emoji" aria-hidden="true">{deck.emoji}</span>
          <h1 className="bk-h1">{deck.name}</h1>
          <p className="bk-sub">{deckLine(deck.cards, deck.due, deck.new, deck.cannotShow)}</p>
        </div>
      </Band>
      <main className="bk-page">
        {deck.cards === 0 ? (
          <section className="bk-empty">
            <h2 className="bk-h2">No cards yet.</h2>
            <Button onPress={add}>Add card</Button>
          </section>
        ) : (
          <>
            <div className={`bk-bar${selection.active ? " is-selecting" : ""}`}>
              {selection.active ? (
                <SelectionBar selection={selection} total={shown?.total ?? 0} onMove={() => setMoving(true)} onTags={() => setTagging(true)} />
              ) : (
              <>
                <SearchField className="bk-search" value={query} onChange={setQuery} aria-label="Search cards">
                  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M13.5 13.5L17 17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                  <Input ref={search} placeholder="Search cards" onKeyDown={(e) => {
                    if (e.key !== "ArrowDown") return;
                    e.preventDefault();
                    firstRow()?.focus();
                  }} />
                  <RACButton className="bk-search-clear" aria-label="Clear search">
                    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
                  </RACButton>
                </SearchField>
                <Button size="sm" variant="secondary" onPress={add}>Add card</Button>
                <Button size="sm" onPress={() => void study(id)}>Study</Button>
              </>
              )}
              {shown !== null && (shown.these > 0 || shown.found.tags.length > 0 || shown.found.starred + shown.found.forgotten + shown.found.paused > 0) && (
                <div className="bk-filters">
                  <FilterChips found={shown.found} filter={filter} onChange={setFilter} />
                  {filterKey === '{"paused":true}' && <Button size="sm" variant="secondary" onPress={() => void unpauseAll()}>{shown.found.paused === 1 ? "Unpause 1 card" : `Unpause all ${formatCount(shown.found.paused)}`}</Button>}
                  {shown.these > 0 && !selection.active && <span className="bk-these"><Button size="sm" variant="secondary" onPress={studyThese}>Study these · {formatCount(shown.these)}</Button></span>}
                </div>
              )}
            </div>

            {shown === null ? null : shown.cards.length === 0 ? (
              <section className="bk-empty is-plain">
                <h2 className="bk-h2">{needle.trim() ? `No cards match ‘${needle.trim()}’.` : "No cards match these filters."}</h2>
              </section>
            ) : (
              <>
                <div onKeyDownCapture={openSelected}>
                  {narrow ? (
                    <GridList
                      {...NO_TYPE_AHEAD} aria-label="Cards" className={`bk-cardlist${selection.active ? " is-selecting" : ""}`} onAction={(key) => open(Number(key))}
                      selectionMode="multiple" selectionBehavior="toggle" escapeKeyBehavior="none" selectedKeys={selection.ids} onSelectionChange={selection.onChange}
                    >
                      {shown.cards.map((c) => (
                        <GridListItem key={c.id} id={c.id} textValue={rowFront(c, previewText(c.front, 80))} className="bk-cardrow">
                          <span className="bk-cr-front">{rowFront(c, previewText(c.front, 80))}{c.starred && <Star />}</span>
                          <span className="bk-cr-back">{rowBack(c, previewText(c.front, 200), previewText(c.back, 200))}</span>
                          {tag(c) && <span className="bk-cr-next">{tag(c)}</span>}
                          <SelectBox />
                        </GridListItem>
                      ))}
                    </GridList>
                  ) : (
                    <Table
                      aria-label="Cards" className={`bk-table${selection.active ? " is-selecting" : ""}`} onRowAction={(key) => open(Number(key))}
                      selectionMode="multiple" selectionBehavior="toggle" escapeKeyBehavior="none" selectedKeys={selection.ids} onSelectionChange={selection.onChange}
                    >
                      <TableHeader>
                        <Column className="bk-th-check" textValue=" "><SelectBox label="Select all cards" /></Column>
                        <Column isRowHeader>Front</Column>
                        <Column>Back</Column>
                        <Column className="bk-th-next">Next review</Column>
                      </TableHeader>
                      <TableBody>
                        {shown.cards.map((c) => (
                          <Row key={c.id} id={c.id} className="bk-tr">
                            {/* The type-ahead of a Table cannot be turned off, so give it a text that no letter matches: S and N are screen keys. */}
                            <Cell textValue=" " className="bk-td bk-td-check"><SelectBox /></Cell>
                            <Cell textValue=" " className="bk-td bk-td-front">{rowFront(c, previewText(c.front, 80))}{c.starred && <Star />}</Cell>
                            <Cell className="bk-td">{rowBack(c, previewText(c.front, 200), previewText(c.back, 200))}</Cell>
                            <Cell className="bk-td bk-td-next">{nextReviewText(nextReview(c, now))}</Cell>
                          </Row>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
                <div ref={endRef} aria-hidden="true" />
                {(needle.trim() !== "" || filterKey !== "{}") && <p className="bk-count">{formatCount(shown.total)} of {cardCount(deck.cards)}</p>}
              </>
            )}
          </>
        )}

        {moving && <MoveSheet title={`Move ${cardCount(selection.ids.size)}`} decks={flat} onClose={() => setMoving(false)} onPick={(to) => { setMoving(false); if (to) void selection.move(to.id); }} />}
        {tagging && (
          <TagsSheet
            cardIds={[...selection.ids]} onClose={() => setTagging(false)}
            onAdd={(add) => { setTagging(false); void selection.tag({ add }); }}
            onRemove={(tag) => { setTagging(false); void selection.tag({ remove: [tag] }); }}
          />
        )}
        {editing === "new" && <CardEditor deckId={id} onClose={closeEditor} />}
        {typeof editing === "number" && <EditCard key={editing} deckId={id} cardId={editing} />}
      </main>
    </>
  );
}
