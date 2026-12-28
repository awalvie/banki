import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Button as RACButton, FileTrigger, Input, Label, TextArea, TextField } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { Stage } from "../components/Stage";
import { MAX_NAME, parseList, type AddedList, type CoverId, type EmojiId, type ListCard, type ListCheck, type ParsedList, type SkipReason } from "../engine";
import { Band } from "./Band";
import { CardContent } from "./CardContent";
import { previewText } from "./card-html";
import { CardRows } from "./card-rows";
import { Clamp } from "./clamp";
import { DeckGone } from "./deck-gone";
import { DeckPath } from "./deck-path";
import { MoveSheet } from "./deck-picker";
import { useEngine } from "./engine-context";
import { cardCount, deckLabel, formatCount, pathLabel } from "./format";
import { useImport } from "./import-context";
import { keepOnDevice } from "./keep-on-device";
import { defineKeys, useKeys } from "./keys";
import { clearDraft, openListFile, setDraft, useDraft, type ListDraft } from "./list-draft";
import { useNoDrop } from "./media";
import { go, href } from "./route";
import { useWrite } from "./use-write";

import "./deck.css";
import "./import.css";
import "./list.css";
import { IconBack, IconCaret } from "./icons";

export const LIST_KEYS = defineKeys(
  "Paste a list",
  [["Ctrl+Enter", ["Ctrl+Enter", "Add the cards"]], ["z", ["Z", "Undo, after you add"]], ["Escape", ["Esc", "Back"]]],
  [["Enter", "Study now, after you add"]],
);

const FILE_TYPES = [".csv", ".tsv", ".txt", "text/csv", "text/tab-separated-values", "text/plain"];
/** An Anki file goes to the import. */
const ANKI_FILE = /\.(apkg|colpkg)$/i;
const NEW_DECK = "New deck";
const SHOWN_SKIPPED = 100;
/** Rows past this are only counted. */
const MAX_ROWS = 1000;
const WHY: Record<SkipReason, string> = { "no-front": "no front", "no-back": "no back", header: "column names", comment: "a comment" };

/** The cards a list makes, the sides swapped if asked. */
const read = ({ text, file, swapped }: ListDraft): ParsedList => {
  const list = parseList(text, { name: file });
  return swapped ? { ...list, cards: list.cards.map((c) => ({ ...c, front: c.back, back: c.front })) } : list;
};

/** The name a new deck gets: what you typed, else the name the file gives, else the file's own. */
const deckName = (draft: ListDraft, list: ParsedList) => draft.name ?? (list.deckName ?? draft.file.replace(/\.[^.]*$/, "")).slice(0, MAX_NAME);

/** The cards that come in, as they will look. */
function Preview({ cards, onSwap }: { cards: ListCard[]; onSwap: () => void }) {
  return (
    <CardRows
      label="Preview" total={cards.length}
      head={<><span>Front</span><span>Back</span><RACButton className="bk-textaction" onPress={onSwap}>Swap</RACButton></>}
      rows={cards.slice(0, MAX_ROWS).map((card) => ({ front: <CardContent html={card.front} />, back: <CardContent html={card.back} /> }))}
    />
  );
}

/** The cards of the list that the deck has already. They are not added. */
function There({ cards }: { cards: ListCard[] }) {
  if (cards.length === 0) return null;
  const more = cards.length - SHOWN_SKIPPED;
  return (
    <details className="bk-skipped">
      <summary>{formatCount(cards.length)} already there</summary>
      <ul data-uicheck-user>
        {cards.slice(0, SHOWN_SKIPPED).map((c, i) => <li key={i}><code>{previewText(c.front, 80)}</code></li>)}
      </ul>
      {more > 0 && <p className="bk-note">and {formatCount(more)} more</p>}
    </details>
  );
}

/** Every line that makes no card, and why. Open while they are few. */
function Skipped({ skipped }: { skipped: ParsedList["skipped"] }) {
  if (skipped.length === 0) return null;
  const more = skipped.length - SHOWN_SKIPPED;
  return (
    <details className="bk-skipped" open={skipped.length <= 3}>
      <summary>{skipped.length === 1 ? "1 line makes no card" : `${formatCount(skipped.length)} lines make no card`}</summary>
      <ul>
        {skipped.slice(0, SHOWN_SKIPPED).map((s) => (
          <li key={s.line}>
            <span>Line {s.line}, {WHY[s.why]}</span>
            <code data-uicheck-user>{s.text}</code>
          </li>
        ))}
      </ul>
      {more > 0 && <p className="bk-note">and {formatCount(more)} more</p>}
    </details>
  );
}

type Done = { added: AddedList; name: string; emoji: EmojiId; cover: CoverId; isNew: boolean; draft: ListDraft };

/** The result, laid out as the result of an Anki import. */
function Added({ done, toDeck, onUndo }: { done: Done; /** You came from the deck, so the way back is the deck. */ toDeck: boolean; onUndo: () => void }) {
  const { added, skipped, deckId } = done.added;
  const [before, after] = added === 0 ? ["Nothing new for ", "."] : ["", done.isNew ? " is in." : " has more cards."];
  const line = [added > 0 && `${cardCount(added)} added`, skipped > 0 && `${formatCount(skipped)} already there`].filter(Boolean).join(" · ");
  return (
    <Stage cover={done.cover} progress={0.5} className="bk-arrive">
      <h1 className="bk-h1 bk-arrive-name">
        <span className="bk-arrive-emoji" aria-hidden="true">{done.emoji}</span>
        {before}<Clamp text={done.name} />{after}
      </h1>
      <p className="bk-kept" role="status">{line}</p>
      <div className="bk-actions is-center">
        {/* As on the import result: Enter studies. */}
        <Button autoFocus onPress={() => go({ name: "review", id: deckId })}>Study now</Button>
        <Button variant="secondary" onPress={() => go(toDeck ? { name: "deck", id: deckId } : { name: "decks" })}>{toDeck ? "Back to deck" : "Back to decks"}</Button>
      </div>
      {added > 0 && <RACButton className="bk-textaction bk-list-undo" onPress={onUndo}>Undo</RACButton>}
    </Stage>
  );
}

/** `into`: the deck the cards go in. Without it, the screen asks. */
export function ListScreen({ into }: { into?: number }) {
  const draft = useDraft();
  const { flat, engine, status, changes } = useEngine();
  const { start } = useImport();
  const write = useWrite();
  const noDrop = useNoDrop();
  // A long list is read after the keystroke shows.
  const later = useDeferredValue(draft);
  const list = useMemo(() => read(later), [later.text, later.file, later.swapped]);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);

  const target = flat.find((d) => d.id === (into ?? draft.deck));
  const name = deckName(draft, list);
  // What the deck has already, so you see only the cards that come in.
  const targetId = target?.id ?? null;
  const [check, setCheck] = useState<{ id: number | null; sort: ListCheck } | null>(null);
  useEffect(() => {
    if (!engine) return;
    let live = true;
    engine.listCheck(targetId).then((sort) => live && setCheck({ id: targetId, sort }), (e) => console.error(e));
    return () => { live = false; };
  }, [engine, targetId, changes]);
  const { fresh, there } = useMemo(() => (check && check.id === targetId ? check.sort(list.cards) : { fresh: list.cards, there: [] }), [check, targetId, list]);
  const unnamed = !target && name.trim() === "";
  const empty = draft.text.trim() === "";

  const add = async () => {
    if (busy || done || !engine || (into !== undefined && !target)) return;
    const now = read(draft);
    if (now.cards.length === 0) return;
    const called = deckName(draft, now).trim();
    if (!target && !called) {
      setTried(true);
      return nameField.current?.focus();
    }
    setBusy(true);
    keepOnDevice();
    const added = await write(() => engine.addList({ cards: now.cards, deck: target ? { id: target.id } : { name: called } }), "banki couldn't add the list.");
    if (added) {
      const deck = target ?? (await engine.listDecks()).find((d) => d.id === added.deckId)!;
      setDone({ added, name: target ? deckLabel(flat, target) : called, emoji: deck.emoji, cover: deck.cover, isNew: !target, draft });
      clearDraft();
      setTried(false);
    }
    setBusy(false);
  };

  const undo = async () => {
    if (!done || busy) return;
    setBusy(true);
    const back = await write(() => done.added.undo(), "banki couldn't take the list back.");
    if (back) {
      setDraft(done.draft);
      setDone(null);
      toast(back.kept === 0 ? "List taken back." : back.kept === 1 ? "List taken back. 1 card you studied or changed stays." : `List taken back. ${formatCount(back.kept)} cards you studied or changed stay.`);
    }
    setBusy(false);
  };

  useKeys(LIST_KEYS, {
    "Ctrl+Enter": (e) => { e.preventDefault(); void add(); },
    z: () => void undo(),
    Escape: () => go(into !== undefined ? { name: "deck", id: into } : { name: done ? "decks" : "import" }),
  });

  if (into !== undefined && !target) return status === "loading" ? null : <DeckGone />;
  if (done) return <Added done={done} toDeck={into !== undefined} onUndo={() => void undo()} />;

  return (
    <>
      <Band cover={into === undefined ? "mist" : target!.cover}>
        <a className="bk-back" href={href(into === undefined ? { name: "import" } : { name: "deck", id: into })}>
          <IconBack />
          {into === undefined ? "Import" : <span data-uicheck-user>{target!.name}</span>}
        </a>
        <h1 className="bk-h1 bk-list-title">{into === undefined ? "Paste a list" : "Import"}</h1>
      </Band>
      <main className="bk-page bk-list">
        <div className="bk-form">
          <TextField className="bk-field bk-list-text" value={draft.text} onChange={(text) => setDraft(text.trim() ? { text, failed: null } : { text, file: "", failed: null })}>
            <Label>One card per line</Label>
            {/* On a touch screen the keyboard would cover "Open a file". */}
            <TextArea rows={5} autoFocus={!noDrop && empty} spellCheck="false" placeholder={"huske - to remember\nkanskje - maybe"} />
          </TextField>
          <div className="bk-list-file">
            <FileTrigger acceptedFileTypes={[...FILE_TYPES, ".apkg", ".colpkg"]} onSelect={(files) => files?.[0] && (ANKI_FILE.test(files[0].name) ? start(files[0], undefined, into) : void openListFile(files[0]))}>
              <Button variant="secondary" size="sm">Open a file</Button>
            </FileTrigger>
            {draft.file && <span className="bk-note" data-uicheck-user>{draft.file}</span>}
          </div>
          {draft.failed && <p className="bk-list-failed" role="alert">{draft.failed}</p>}
        </div>

        {!empty && fresh.length > 0 && <Preview cards={fresh} onSwap={() => setDraft({ swapped: !draft.swapped })} />}
        {!empty && list.cards.length === 0 && (
          <p className="bk-list-none" role="status">No cards yet. Put a tab, comma, semicolon or " - " between front and back.</p>
        )}
        {!empty && list.cards.length > 0 && fresh.length === 0 && <p className="bk-list-none" role="status">Nothing new.</p>}
        {!empty && <There cards={there} />}
        {!empty && <Skipped skipped={list.skipped} />}

        {!empty && list.cards.length > 0 && (
          <div className="bk-form bk-list-where">
            {into === undefined && <div className="bk-field">
              <span className="bk-label" aria-hidden="true">Deck</span>
              <RACButton className="bk-select" aria-label={`Deck: ${target ? pathLabel(target.path) : NEW_DECK}`} aria-haspopup="dialog" onPress={() => setPicking(true)}>
                {target ? <span><span aria-hidden="true">{target.emoji}</span><DeckPath text={pathLabel(target.path)} /></span> : <span>{NEW_DECK}</span>}
                <IconCaret />
              </RACButton>
            </div>}
            {picking && <MoveSheet title="Deck" decks={flat} top={NEW_DECK} onClose={() => setPicking(false)} onPick={(to) => { setPicking(false); setDraft({ deck: to?.id ?? null }); }} />}
            {!target && (
              <TextField className="bk-field" value={name} onChange={(typed) => setDraft({ name: typed })} maxLength={MAX_NAME} isInvalid={tried && unnamed}>
                <Label>Name</Label>
                <Input ref={nameField} />
                {tried && unnamed && <span className="bk-err">A deck needs a name.</span>}
              </TextField>
            )}
            {list.deckCount > 1 && <p className="bk-note">The file names {formatCount(list.deckCount)} decks. All cards go in this one.</p>}
            {fresh.length > 0 && <div className="bk-actions">
              <Button isDisabled={busy || !engine} onPress={() => void add()}>{busy ? "Adding…" : `Add ${cardCount(fresh.length)}`}</Button>
            </div>}
          </div>
        )}
      </main>
    </>
  );
}
