import { useDeferredValue, useMemo, useRef, useState } from "react";
import { Button as RACButton, FileTrigger, Input, Label, ListBox, ListBoxItem, Popover, Select, SelectValue, TextArea, TextField } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { Stage } from "../components/Stage";
import { MAX_NAME, parseList, type AddedList, type CoverId, type EmojiId, type ParsedList, type SkipReason } from "../engine";
import { Band } from "./Band";
import { CardContent } from "./CardContent";
import { useEngine } from "./engine-context";
import { cardCount, formatCount, pathLabel } from "./format";
import { defineKeys, useKeys } from "./keys";
import { clearDraft, openListFile, setDraft, useDraft, type ListDraft } from "./list-draft";
import { useNoDrop } from "./media";
import { go, href } from "./route";
import { useWrite } from "./use-write";

import "./deck.css";
import "./import.css";
import "./list.css";

export const LIST_KEYS = defineKeys(
  "Paste a list",
  [["Ctrl+Enter", ["Ctrl+Enter", "Add the cards"]], ["z", ["Z", "Undo, after you add"]], ["Escape", ["Esc", "Back"]]],
  [["Enter", "Study now, after you add"]],
);

const FILE_TYPES = [".csv", ".tsv", ".txt", "text/csv", "text/tab-separated-values", "text/plain"];
const SHOWN_CARDS = 4;
const SHOWN_SKIPPED = 100;
const WHY: Record<SkipReason, string> = { "no-front": "no front", "no-back": "no back", header: "column names", comment: "a comment" };

/** The cards a list makes, the sides swapped if asked. */
const read = ({ text, file, swapped }: ListDraft): ParsedList => {
  const list = parseList(text, { name: file });
  return swapped ? { ...list, cards: list.cards.map((c) => ({ ...c, front: c.back, back: c.front })) } : list;
};

/** The name a new deck gets: what you typed, else the name the file gives, else the file's own. */
const deckName = (draft: ListDraft, list: ParsedList) => draft.name ?? (list.deckName ?? draft.file.replace(/\.[^.]*$/, "")).slice(0, MAX_NAME);

/** The first cards, as they will look. */
function Preview({ list, onSwap }: { list: ParsedList; onSwap: () => void }) {
  const more = list.cards.length - SHOWN_CARDS;
  return (
    <section className="bk-preview" aria-label="Preview">
      <div className="bk-preview-head">
        <span>Front</span>
        <span>Back</span>
        <RACButton className="bk-textaction" onPress={onSwap}>Swap</RACButton>
      </div>
      <ul data-uicheck-user>
        {list.cards.slice(0, SHOWN_CARDS).map((card, i) => (
          <li key={i}>
            <CardContent className="bk-preview-front" html={card.front} />
            <CardContent className="bk-preview-back" html={card.back} />
          </li>
        ))}
      </ul>
      {more > 0 && <p className="bk-note">and {formatCount(more)} more</p>}
    </section>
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
function Added({ done, onUndo }: { done: Done; onUndo: () => void }) {
  const { added, skipped, deckId } = done.added;
  const title = added === 0 ? `Nothing new for ${done.name}.` : done.isNew ? `${done.name} is in.` : `${done.name} has more cards.`;
  const line = [added > 0 && `${cardCount(added)} added`, skipped > 0 && `${formatCount(skipped)} already there`].filter(Boolean).join(" · ");
  return (
    <Stage cover={done.cover} progress={0.5} className="bk-arrive">
      <h1 className="bk-h1 bk-arrive-name">
        <span className="bk-arrive-emoji" aria-hidden="true">{done.emoji}</span>
        {title}
      </h1>
      <p className="bk-kept" role="status">{line}</p>
      <div className="bk-actions is-center">
        {/* As on the import result: Enter studies. */}
        <Button autoFocus onPress={() => go({ name: "review", id: deckId })}>Study now</Button>
        <Button variant="secondary" onPress={() => go({ name: "decks" })}>Back to decks</Button>
      </div>
      {added > 0 && <RACButton className="bk-textaction bk-list-undo" onPress={onUndo}>Undo</RACButton>}
    </Stage>
  );
}

export function ListScreen() {
  const draft = useDraft();
  const { flat, engine } = useEngine();
  const write = useWrite();
  const noDrop = useNoDrop();
  // A long list is read after the keystroke shows.
  const later = useDeferredValue(draft);
  const list = useMemo(() => read(later), [later.text, later.file, later.swapped]);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);

  const target = flat.find((d) => d.id === draft.deck);
  const name = deckName(draft, list);
  const unnamed = !target && name.trim() === "";
  const empty = draft.text.trim() === "";

  const add = async () => {
    if (busy || done || !engine) return;
    const now = read(draft);
    if (now.cards.length === 0) return;
    const called = deckName(draft, now).trim();
    if (!target && !called) {
      setTried(true);
      return nameField.current?.focus();
    }
    setBusy(true);
    // As at a first import: ask the browser not to clear the decks when space runs low.
    void navigator.storage?.persist?.().catch(() => undefined);
    const added = await write(() => engine.addList({ cards: now.cards, deck: target ? { id: target.id } : { name: called } }), "banki couldn't add the list.");
    if (added) {
      const deck = target ?? (await engine.listDecks()).find((d) => d.id === added.deckId)!;
      setDone({ added, name: target ? pathLabel(target.path) : called, emoji: deck.emoji, cover: deck.cover, isNew: !target, draft });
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
      toast(back.kept === 0 ? "List taken back" : back.kept === 1 ? "List taken back. 1 card you studied or changed stays." : `List taken back. ${formatCount(back.kept)} cards you studied or changed stay.`);
    }
    setBusy(false);
  };

  useKeys(LIST_KEYS, {
    "Ctrl+Enter": (e) => { e.preventDefault(); void add(); },
    z: () => void undo(),
    Escape: () => go({ name: done ? "decks" : "import" }),
  });

  if (done) return <Added done={done} onUndo={() => void undo()} />;

  return (
    <>
      <Band cover="mist">
        <a className="bk-back" href={href({ name: "import" })}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
          Import
        </a>
        <h1 className="bk-h1 bk-list-title">Paste a list</h1>
      </Band>
      <main className="bk-page bk-list">
        <div className="bk-form">
          <TextField className="bk-field bk-list-text" value={draft.text} onChange={(text) => setDraft(text.trim() ? { text, failed: null } : { text, file: "", failed: null })}>
            <Label>One card per line</Label>
            {/* On a touch screen the keyboard would cover "Open a file". */}
            <TextArea rows={5} autoFocus={!noDrop && empty} spellCheck="false" placeholder={"huske - to remember\nkanskje - maybe"} />
          </TextField>
          <div className="bk-list-file">
            <FileTrigger acceptedFileTypes={FILE_TYPES} onSelect={(files) => files?.[0] && void openListFile(files[0])}>
              <Button variant="secondary" size="sm">Open a file</Button>
            </FileTrigger>
            {draft.file && <span className="bk-note" data-uicheck-user>{draft.file}</span>}
          </div>
          {draft.failed && <p className="bk-list-failed" role="alert">{draft.failed}</p>}
        </div>

        {!empty && list.cards.length > 0 && <Preview list={list} onSwap={() => setDraft({ swapped: !draft.swapped })} />}
        {!empty && list.cards.length === 0 && (
          <p className="bk-list-none" role="status">No cards yet. Put a tab, comma, semicolon or " - " between front and back.</p>
        )}
        {!empty && <Skipped skipped={list.skipped} />}

        {!empty && list.cards.length > 0 && (
          <div className="bk-form bk-list-where">
            <Select className="bk-field" selectedKey={target?.id ?? "new"} onSelectionChange={(key) => setDraft({ deck: key === "new" ? null : Number(key) })}>
              <Label className="bk-label">Deck</Label>
              <RACButton className="bk-select">
                <SelectValue />
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
              </RACButton>
              <Popover className="bk-pop is-select">
                <ListBox className="bk-menu">
                  <ListBoxItem id="new" className="bk-item">New deck</ListBoxItem>
                  {flat.map((d) => (
                    <ListBoxItem key={d.id} id={d.id} textValue={pathLabel(d.path)} className="bk-item">{d.emoji} {pathLabel(d.path)}</ListBoxItem>
                  ))}
                </ListBox>
              </Popover>
            </Select>
            {!target && (
              <TextField className="bk-field" value={name} onChange={(typed) => setDraft({ name: typed })} maxLength={MAX_NAME} isInvalid={tried && unnamed}>
                <Label>Name</Label>
                <Input ref={nameField} />
                {tried && unnamed && <span className="bk-err">A deck needs a name.</span>}
              </TextField>
            )}
            {list.deckCount > 1 && <p className="bk-note">The file names {formatCount(list.deckCount)} decks. All cards go in this one.</p>}
            <div className="bk-actions">
              <Button isDisabled={busy || !engine} onPress={() => void add()}>{busy ? "Adding…" : `Add ${cardCount(list.cards.length)}`}</Button>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
