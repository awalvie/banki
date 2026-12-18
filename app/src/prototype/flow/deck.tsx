import { useEffect, useRef, useState } from "react";
import { Input, SearchField, Button as RACButton } from "react-aria-components";
import { Button } from "../../components/Button";
import { CardEditor } from "./editor";
import { useDeckMenu } from "./deckmenu";
import { go, replace } from "./router";
import { Gone } from "./review";
import { fmt, useStore } from "./store";
import { BackLink, BandHead, Cover, Cross, MoreMenu, useKeys, useNarrow } from "./ui";

export function DeckScreen({ id, sub, arg }: { id: string; sub?: string; arg?: string }) {
  const st = useStore();
  const narrow = useNarrow();
  const deck = st.deck(id);
  const [q, setQ] = useState(sub === "nomatch" ? "glemme" : "");
  const search = useRef<HTMLInputElement>(null);
  const menu = useDeckMenu({
    initial: sub === "delete" || sub === "rename" || sub === "cover" || sub === "perday" ? { k: sub, id } : null,
    onDeleted: () => go("/decks"),
  });

  if (!deck) return <Gone />;
  const cards = sub === "empty" ? [] : deck.cards;
  const needle = q.trim().toLowerCase();
  const rows = cards
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !needle || c.front.toLowerCase().includes(needle) || c.back.toLowerCase().includes(needle));
  const base = `/deck/${id}`;
  const open = (i: number) => go(`${base}/edit/${i}`);
  const study = () => { st.setOrigin(base); st.startSession(id); go(`/review/${id}`); };
  const sentence = `${fmt(sub === "empty" ? 0 : deck.total)} cards · ${deck.due} due`;

  useKeys({
    "/": (e) => { e.preventDefault(); search.current?.focus(); },
    s: study,
    n: () => go(`${base}/add`),
    Escape: () => (q ? setQ("") : go("/decks")),
  });

  const editIdx = sub === "edit" ? Number(arg ?? 0) : undefined;

  return (
    <>
    <BandHead cover={deck.cover} tall>
      <BackLink to="/decks" />
      {cards.length === 0 && <MoreMenu className="fl-band-menu" label="Deck menu" defaultOpen={sub === "menu"} groups={menu.items(deck)} />}
      <div className="fl-deck-title">
        <span className="fl-emoji" aria-hidden="true">{deck.emoji}</span>
        <h1 className="fl-h1">{deck.name}</h1>
        <p className="fl-sub">{sentence}</p>
      </div>
    </BandHead>
    <main className="fl-page fl-wide">

      {cards.length > 0 ? (
        <div className="fl-bar-row">
          <SearchField className="fl-search" value={q} onChange={setQ} aria-label="Search cards" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setQ(""); (e.target as HTMLElement).blur(); } }}>
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M13.5 13.5L17 17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            <Input ref={search} placeholder="Search cards" />
            <RACButton className="fl-search-clear" aria-label="Clear search"><Cross /></RACButton>
          </SearchField>
          <Button size="sm" variant="secondary" onPress={() => go(`${base}/add`)}>Add card</Button>
          <Button size="sm" onPress={study}>Study</Button>
          <MoreMenu label="Deck menu" defaultOpen={sub === "menu"} groups={menu.items(deck)} />
        </div>
      ) : null}

      {cards.length === 0 ? (
        <section className="fl-emptybox">
          <Cover cover={deck.cover} className="fl-hero" />
          <h2 className="fl-h2">No cards yet.</h2>
          <Button onPress={() => go(`${base}/add`)}>Add card</Button>
        </section>
      ) : rows.length === 0 ? (
        <section className="fl-emptybox is-plain">
          <h2 className="fl-h2">No cards match ‘{q}’.</h2>
          <Button variant="secondary" onPress={() => setQ("")}>Clear search</Button>
        </section>
      ) : narrow ? (
        <ul className="fl-list">
          {rows.map(({ c, i }) => (
            <li key={i}>
              <RACButton className="fl-listrow" onPress={() => open(i)}>
                <span className="fl-lr-front">{c.front}</span>
                <span className="fl-lr-back">{c.back}</span>
                <span className="fl-lr-next">{c.next}</span>
              </RACButton>
            </li>
          ))}
        </ul>
      ) : (
        <table className="fl-table" aria-label="Cards">
          <thead>
            <tr><th scope="col">Front</th><th scope="col">Back</th><th scope="col" className="fl-th-next">Next review</th></tr>
          </thead>
          <tbody>
            {rows.map(({ c, i }) => (
              <tr
                key={i}
                className="fl-tr"
                tabIndex={0}
                onClick={() => open(i)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); open(i); } }}
              >
                <td className="fl-td fl-td-front">{c.front}</td>
                <td className="fl-td">{c.back}</td>
                <td className="fl-td fl-td-next">{c.next}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {rows.length > 0 && <p className="fl-count">{rows.length} of {fmt(sub === "empty" ? 0 : deck.total)} cards</p>}

      {sub === "add" && <CardEditor mode="add" deckId={id} onClose={() => replace(base)} />}
      {editIdx !== undefined && <CardEditor mode="edit" deckId={id} index={editIdx} onClose={() => replace(base)} />}
      {menu.dialogs}
    </main>
    </>
  );
}
void useEffect;
