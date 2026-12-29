import { useEffect, useRef, useState } from "react";
import { Button as RACButton, Tree, TreeItem, TreeItemContent, type TreeState } from "react-aria-components";
import { Button } from "../components/Button";
import type { DeckNode } from "../engine";
import { Band } from "./Band";
import { RestoreButton, RestoreConfirm, RestoreError, useBackupHint, useRestore } from "./backup";
import { firstToStudy, takeStudied } from "./deck-focus";
import { NameDialog } from "./dialogs";
import { useEngine } from "./engine-context";
import { useFocusedDeck } from "./focused-deck";
import { IconChevron, IconInfo, IconPlay, IconPlus } from "./icons";
import { defineKeys, useKeys } from "./keys";
import { NO_TYPE_AHEAD, TAB_NAVIGATION } from "./tree-keys";
import { go, href } from "./route";
import { formatCount, todayLine } from "./format";
import { useFreshCounts } from "./fresh";
import { useStudy } from "./study";
import { useSync } from "./sync-context";
import { NOT_SAVED_LINE } from "./import-text";
import { keepOnDevice } from "./keep-on-device";

export const DECKS_KEYS = defineKeys(
  "Decks",
  [["ArrowDown", null], ["ArrowRight", ["→", "Open deck, or its sub-decks"]], ["s", ["S", "Study"]], ["n", ["N", "Add card"]], ["i", ["I", "Import"]]],
  [["Up / Down", "Move"], ["Enter", "Open deck"], ["←", "Close the sub-decks"]],
);

export function Decks() {
  const { decks, flat, status, mode, change, refreshDecks, restore: rescue, saveStray } = useEngine();
  const study = useStudy();
  const [naming, setNaming] = useState(false);
  const ready = status === "ready";
  const { available, login, timer, open } = useSync();
  // A device that just signed in has no decks until the first sync brings them.
  const coming = login !== null && timer.syncedAt === null && timer.problem === null;
  const { line: keepBackup } = useBackupHint();
  const restore = useRestore(() => undefined);
  const dueToday = decks.reduce((n, d) => n + d.due, 0);
  const newToday = decks.reduce((n, d) => n + d.new, 0);

  // Ratings and a new day change the counts. Read them again when the screen opens.
  useEffect(() => { void refreshDecks(); }, [refreshDecks]);
  useFreshCounts(refreshDecks);

  // Back from a review: the row of that deck has focus again.
  useEffect(() => {
    if (!ready) return;
    const frame = requestAnimationFrame(() => {
      const id = takeStudied();
      if (id !== null) document.querySelector<HTMLElement>(`.bk-rows [data-key="${id}"]`)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [ready]);

  // The deck whose row has focus, or whose button or link in the row has it (the Tree keeps that in its state, which the rows hand to this ref).
  // Right arrow opens it, unless it has sub-decks: there it opens the row.
  const tree = useRef<TreeState<unknown> | null>(null);
  const focused = () => {
    const { isFocused, focusedKey } = tree.current?.selectionManager ?? {};
    return isFocused ? flat.find((d) => d.id === focusedKey) : undefined;
  };
  // The command menu asks for the focused deck when it opens. It reads it from here, so it is never stale: this is gone when Decks is.
  const focusedDeck = useFocusedDeck();
  useEffect(() => {
    focusedDeck.current = () => focused()?.id ?? null;
    return () => { focusedDeck.current = null; };
  });
  useKeys(DECKS_KEYS, {
    i: () => go({ name: "import" }),
    ArrowRight: () => { const d = focused(); if (d && d.children.length === 0) go({ name: "deck", id: d.id }); },
    n: () => { const d = focused(); if (d) go({ name: "deck", id: d.id, card: "new" }); },
    s: () => { const d = focused() ?? firstToStudy(flat); if (d) void study(d.id); },
    // With no focus, Down goes to the first row. In the list, the tree moves by itself.
    ArrowDown: (e) => {
      if (document.activeElement !== document.body) return;
      const row = document.querySelector<HTMLElement>('.bk-rows [role="row"]');
      if (!row) return;
      e.preventDefault();
      row.focus();
    },
  });

  return (
    <>
      <Band cover="sun">
        <h1 className="bk-h1">Decks</h1>
        {ready && decks.length > 0 && (
          <p className="bk-sub">{todayLine(dueToday, newToday)}</p>
        )}
      </Band>
      <main className={`bk-page${status === "locked" || status === "error" || (ready && decks.length === 0) ? " is-empty" : ""}`}>
        {status === "locked" ? (
          <section className="bk-empty">
            <h2 className="bk-h2">banki is open in another tab.</h2>
            <div className="bk-actions"><Button onPress={() => location.reload()}>Try again</Button></div>
          </section>
        ) : status === "error" ? (
          <section className="bk-empty">
            <h2 className="bk-h2">banki couldn't open your decks.</h2>
            <RestoreError error={restore.error} />
            <div className="bk-actions">
              <Button onPress={() => location.reload()}>Try again</Button>
              {rescue && <RestoreButton restore={restore} />}
            </div>
            <RestoreConfirm restore={restore} />
          </section>
        ) : ready && decks.length === 0 && coming ? (
          <section className="bk-empty">
            <h2 className="bk-h2" role="status">Getting your decks…</h2>
          </section>
        ) : ready && decks.length === 0 ? (
          <section className="bk-empty">
            <h2 className="bk-h2">No decks yet.</h2>
            <p className="bk-sub">Bring your Anki decks over, progress and all.</p>
            <div className="bk-actions">
              <Button onPress={() => go({ name: "import" })}>Import from Anki</Button>
              <Button variant="secondary" onPress={() => setNaming(true)}>Start a new deck</Button>
              {available && !login && <Button variant="secondary" onPress={open}>Sign in</Button>}
            </div>
          </section>
        ) : ready ? (
          <>
            <Tree aria-label="Decks" className="bk-rows" {...TAB_NAVIGATION} {...NO_TYPE_AHEAD} defaultExpandedKeys={flat.filter((d) => d.children.length > 0).map((d) => d.id)}>
              {decks.map((d) => <DeckRow key={d.id} deck={d} tree={tree} onStudy={(id) => void study(id)} />)}
            </Tree>
            <RACButton className="bk-new-row" onPress={() => setNaming(true)}>
              <IconPlus />
              New deck
            </RACButton>
          </>
        ) : null}

        {naming && (
          <NameDialog title="New deck" cta="Create" onClose={() => setNaming(false)} onSave={async (name) => {
            // The first deck of your own: before the write, while this is still your action.
            if (flat.length === 0) keepOnDevice();
            const deck = await change((e) => e.createDeck(name));
            setNaming(false);
            // The card editor opens at once. The deck page is under it, so Esc leaves you there.
            go({ name: "deck", id: deck.id });
            go({ name: "deck", id: deck.id, card: "new" });
          }} />
        )}
        {mode === "memory" && (
          <p className="bk-notice is-foot" role="status">
            <IconInfo />
            <span>{NOT_SAVED_LINE}</span>
          </p>
        )}
        {saveStray && (
          <div className="bk-notice is-foot" role="status">
            <IconInfo />
            <span>Some of your decks are not in this list.</span>
            <Button size="sm" variant="secondary" onPress={() => void saveStray()}>Save them to a file</Button>
          </div>
        )}
        {keepBackup && (
          <p className="bk-notice is-foot" role="status">
            <IconInfo />
            <span>Your decks live in this browser. Keep a backup.</span>
          </p>
        )}
      </main>
    </>
  );
}

/**
 * Up and Down move between rows. Enter or a click opens the deck, and the play button studies it. Right arrow opens a row that has sub-decks (Left closes it),
 * or opens the deck when it has none. N adds a card to it. Sub-decks are rows below, in the same tree.
 */
function DeckRow({ deck, tree, onStudy }: { deck: DeckNode; tree: { current: TreeState<unknown> | null }; onStudy: (id: number) => void }) {
  return (
    <TreeItem
      id={deck.id}
      textValue={deck.name}
      className="bk-node"
      onAction={() => go({ name: "deck", id: deck.id })}
    >
      <TreeItemContent>
        {({ state }) => {
          tree.current = state;
          return (
        <div className="bk-row">
          <div className="bk-row-body">
            <span className="bk-emoji" aria-hidden="true">{deck.emoji}</span>
            <div className="bk-row-text">
              <a className="bk-row-name" href={href({ name: "deck", id: deck.id })}>{deck.name}</a>
              <span className="bk-row-counts">
                {deck.due > 0 ? <b className="bk-due">{formatCount(deck.due)} due</b> : deck.new === 0 && <span className="bk-nodue">Nothing due</span>}
                {deck.new > 0 && <span className="bk-new">{formatCount(deck.new)} new</span>}
                {deck.children.length > 0 && <span className="bk-subs">{formatCount(deck.children.length)} sub-deck{deck.children.length === 1 ? "" : "s"}</span>}
              </span>
            </div>
          </div>
          <div className="bk-row-actions">
            {deck.children.length > 0 && <RACButton slot="chevron" className="bk-chevron" aria-label={`Sub-decks of ${deck.name}`}><IconChevron /></RACButton>}
            <Button size="sm" variant={deck.due === 0 && deck.new === 0 ? "quiet" : "primary"} aria-label={`Study ${deck.name}`} onPress={() => onStudy(deck.id)}><span className="bk-study-text">Study</span><span className="bk-study-icon"><IconPlay /></span></Button>
          </div>
        </div>
          );
        }}
      </TreeItemContent>
      {deck.children.map((child) => <DeckRow key={child.id} deck={child} tree={tree} onStudy={onStudy} />)}
    </TreeItem>
  );
}
