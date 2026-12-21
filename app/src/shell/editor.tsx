import { useLayoutEffect, useRef, useState, type ComponentProps, type FocusEvent, type RefObject } from "react";
import {
  Button as RACButton, Label, ListBox, ListBoxItem, Popover, Select, SelectValue, TextArea, TextField,
} from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { canEdit, type Card } from "../engine";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { nextReview, pathLabel } from "./format";
import { defineKeys, useKeys } from "./keys";
import { CardContent } from "./CardContent";
import { openField, saveField } from "./field-text";
import { Sheet } from "./Sheet";

export const EDITOR_KEYS = defineKeys(
  "Card editor",
  [["Ctrl+Enter", ["Ctrl+Enter", "Save"]], ["Ctrl+Shift+Enter", ["Ctrl+Shift+Enter", "Save and add another"]]],
  [["Tab", "Next field"], ["Esc", "Close"]],
);

/** One sentence from the same data the table shows. */
const nextNote = (card: Card, now: number) => {
  const next = nextReview(card, now);
  switch (next.kind) {
    case "paused": return "Paused. It stays out of review.";
    case "new": return "New card, not seen yet.";
    case "today": return "Due today.";
    case "days": return `Next review in ${next.days === 1 ? "1 day" : `${next.days} days`}.`;
  }
};

type EditorProps = { deckId: number; card?: Card; onClose: () => void };

/** A side banki cannot write back to one field: its text as the card shows it, and why there is no text box. */
function FixedSide({ label, html }: { label: string; html: string }) {
  return (
    <div className="bk-field">
      <span className="bk-label">{label}</span>
      <div className="bk-readonly" data-uicheck-user>
        <CardContent className="bk-ro-back" html={html} />
      </div>
      <p className="bk-note">banki can't edit this side yet.</p>
    </div>
  );
}

/** Add a card (no `card`) or edit one. A card banki cannot edit opens read-only. `onClose` leaves the editor. */
export function CardEditor(props: EditorProps) {
  return props.card && !canEdit(props.card) ? <ReadOnlyCard card={props.card} onClose={props.onClose} /> : <CardForm {...props} />;
}

/**
 * Pause card / Unpause card, with a toast that can take it back. `after` runs once the card is changed.
 * It keeps its own `paused`, because the card it was given may be an older copy (a review run's).
 */
function usePause(card: Card | undefined, after: () => void) {
  const { change } = useEngine();
  const [paused, setPaused] = useState(card?.paused ?? false);
  const [busy, setBusy] = useState(false);
  const set = async (to: boolean) => {
    await change((e) => e.setPaused([card!.id], to));
    setPaused(to);
  };
  const failed = (to: boolean) => (e: unknown) => {
    console.error(e);
    toast.error(failedLine(e, `banki couldn't ${to ? "pause" : "unpause"} the card.`));
  };
  const toggle = async () => {
    if (!card || busy) return;
    const to = !paused;
    setBusy(true);
    try {
      await set(to);
      toast(to ? "Card paused" : "Card unpaused", { action: { label: "Undo", onClick: () => void set(!to).catch(failed(!to)) } });
      after();
    } catch (e) {
      failed(to)(e);
    }
    setBusy(false);
  };
  return { paused, busy, toggle };
}

function PauseButton({ paused, busy, toggle }: ReturnType<typeof usePause>) {
  return <RACButton className="bk-textaction" isDisabled={busy} onPress={() => void toggle()}>{paused ? "Unpause card" : "Pause card"}</RACButton>;
}

/** A card banki cannot edit: its text, no fields, no keys, one line why. */
function ReadOnlyCard({ card, onClose }: { card: Card; onClose: () => void }) {
  const pause = usePause(card, onClose);
  return (
    <Sheet isOpen title="Card" onClose={onClose}>
      <div className="bk-form">
        <div className="bk-readonly" data-uicheck-user>
          <CardContent className="bk-ro-front" html={card.front} />
          {card.back !== "" && <CardContent className="bk-ro-back" html={card.back} />}
        </div>
        <p className="bk-note">{card.kind === "cloze" ? "banki can't edit cloze cards yet." : "banki can't edit this card type yet."}</p>
        <div className="bk-dialog-actions"><Button onPress={onClose}>Close</Button></div>
        <div className="bk-editor-more"><PauseButton {...pause} /></div>
      </div>
    </Sheet>
  );
}

/** A text area as tall as its text, so every line you type is in view. */
function GrowingArea({ inputRef, ...props }: ComponentProps<typeof TextArea> & { inputRef?: RefObject<HTMLTextAreaElement | null> }) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? own;
  useLayoutEffect(() => {
    const area = ref.current;
    if (!area) return;
    const fit = () => {
      area.style.height = "auto";
      area.style.height = `${area.scrollHeight}px`;
    };
    fit();
    // The field gets its value after this runs, and each keystroke changes it.
    const frame = requestAnimationFrame(fit);
    area.addEventListener("input", fit);
    return () => {
      cancelAnimationFrame(frame);
      area.removeEventListener("input", fit);
    };
  });
  return <TextArea ref={ref} {...props} />;
}

const FORMATTED_LINE = "This card has formatting. Keep the tags to keep it.";

/** The images in the source of a field, drawn under it: a tag alone does not say which picture it is. */
function FieldImages({ source }: { source: string }) {
  const images = source.match(/<img\b[^>]*>/gi);
  if (!images) return null;
  // Parsed only to give each image a name, its file's, when it has none. CardContent cleans the result as it does all card text.
  const body = new DOMParser().parseFromString(images.join(""), "text/html").body;
  for (const img of body.querySelectorAll("img:not([alt])")) img.setAttribute("alt", img.getAttribute("src") ?? "");
  return <CardContent className="bk-field-images" html={body.innerHTML} />;
}

function CardForm({ deckId, card, onClose }: EditorProps) {
  const { flat, engine, change } = useEngine();
  // The stored field of each side. A new card has two empty ones.
  const editable = card?.editable ?? { front: "", back: "" };
  const fixed = { front: editable.front === null, back: editable.back === null };
  // What the card holds when it opens. Only a field you changed is written back.
  const [opened] = useState(() => ({ front: openField(editable.front ?? ""), back: openField(editable.back ?? "") }));
  const [front, setFront] = useState(opened.front.text);
  const [back, setBack] = useState(opened.back.text);
  // An empty field is named only after you leave it, or try to save.
  const [passed, setPassed] = useState({ front: false, back: false });
  const [tried, setTried] = useState(false);
  const [target, setTarget] = useState(deckId);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const frontField = useRef<HTMLTextAreaElement>(null);

  const frontChanged = front !== opened.front.text;
  const backChanged = back !== opened.back.text;
  // A field of an old card that you did not touch is not checked: it is not written.
  const frontEmpty = front.trim() === "" && (!card || frontChanged);
  const backEmpty = back.trim() === "" && (!card || backChanged);
  const canSave = !busy && !asking && engine !== null;
  const showFront = frontEmpty && (passed.front || tried);
  const showBack = backEmpty && (passed.back || tried);
  // Any unsaved change asks before it is thrown away.
  const dirty = frontChanged || backChanged;
  // The line goes under the last field that needs it, once.
  const formattedUnder = opened.back.formatted ? "back" : opened.front.formatted ? "front" : null;
  // A press on a button is not leaving the field: a line that appears then would move the button away.
  const leftField = (side: "front" | "back") => (e: FocusEvent) => {
    if (!(e.relatedTarget instanceof HTMLButtonElement)) setPassed((p) => ({ ...p, [side]: true }));
  };

  // With nothing typed, Pause closes the editor, like Delete card. With typed text it stays, so nothing is lost.
  const pause = usePause(card, () => {
    if (!dirty) onClose();
  });

  const close = () => {
    if (asking) setAsking(false);
    else if (dirty) setAsking(true);
    else onClose();
  };

  const save = async (another: boolean) => {
    if (!canSave) return;
    if (frontEmpty || backEmpty) return setTried(true);
    setBusy(true);
    try {
      await change((e) =>
        card
          ? e.editCard(card.id, {
              ...(frontChanged && { front: saveField(front, opened.front.formatted) }),
              ...(backChanged && { back: saveField(back, opened.back.formatted) }),
            })
          : e.addCard(target, { front: saveField(front, false), back: saveField(back, false) }),
      );
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't save the card."));
      setBusy(false);
      return;
    }
    toast("Card saved");
    setBusy(false);
    if (another && !card) {
      setFront("");
      setBack("");
      setPassed({ front: false, back: false });
      setTried(false);
      frontField.current?.focus();
    } else onClose();
  };

  const remove = async () => {
    if (!card || busy) return;
    setBusy(true);
    try {
      const deleted = await change((e) => e.deleteCard(card.id));
      onClose();
      toast("Card deleted", {
        action: {
          label: "Undo",
          onClick: () => change(() => deleted.undo()).catch((e) => {
            console.error(e);
            toast.error(failedLine(e, "banki couldn't bring the card back."));
          }),
        },
      });
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't delete the card."));
      setBusy(false);
    }
  };

  useKeys(
    EDITOR_KEYS,
    {
      "Ctrl+Enter": (e) => { e.preventDefault(); void save(false); },
      "Ctrl+Shift+Enter": (e) => { e.preventDefault(); void save(true); },
    },
    { inDialog: true },
  );

  if (asking) {
    return (
      <Sheet isOpen title="Discard this card?" onClose={close}>
        {/* The key makes these new elements, not the form's reused, so the focus lands. */}
        <div key="ask" className="bk-dialog-actions">
          <Button autoFocus onPress={() => setAsking(false)}>Keep editing</Button>
          <Button variant="danger" onPress={onClose}>Discard</Button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet isOpen title={card ? "Edit card" : "Add card"} onClose={close}>
      <div className="bk-form">
        {!card && (
          <Select className="bk-field" selectedKey={target} onSelectionChange={(key) => setTarget(Number(key))}>
            <Label className="bk-label">Deck</Label>
            <RACButton className="bk-select">
              <SelectValue />
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
            </RACButton>
            <Popover className="bk-pop is-select">
              <ListBox className="bk-menu">
                {flat.map((d) => (
                  <ListBoxItem key={d.id} id={d.id} textValue={pathLabel(d.path)} className="bk-item">{d.emoji} {pathLabel(d.path)}</ListBoxItem>
                ))}
              </ListBox>
            </Popover>
          </Select>
        )}
        {fixed.front ? <FixedSide label="Front" html={card!.front} /> : <TextField className="bk-field" value={front} onChange={setFront} onBlur={leftField("front")} autoFocus isInvalid={showFront}>
          <Label>Front</Label>
          <GrowingArea inputRef={frontField} rows={1} />
          {showFront && <span className="bk-err">Write something on the front.</span>}
          {opened.front.formatted && <FieldImages source={front} />}
          {formattedUnder === "front" && <p className="bk-note">{FORMATTED_LINE}</p>}
        </TextField>}
        {fixed.back ? <FixedSide label="Back" html={card!.back} /> : <TextField className="bk-field" value={back} onChange={setBack} onBlur={leftField("back")} autoFocus={fixed.front} isInvalid={showBack}>
          <Label>Back</Label>
          <GrowingArea rows={3} />
          {showBack && <span className="bk-err">Write something on the back.</span>}
          {opened.back.formatted && <FieldImages source={back} />}
          {formattedUnder === "back" && <p className="bk-note">{FORMATTED_LINE}</p>}
        </TextField>}
        {card?.linked && <p className="bk-note">{card.cardsChanged > 2 ? `All ${card.cardsChanged} cards change when you save.` : "Both cards change when you save."}</p>}
        {card && formattedUnder === null && <p className="bk-note">{nextNote({ ...card, paused: pause.paused }, Date.now())}</p>}
        <div className="bk-dialog-actions bk-editor-actions">
          <Button variant="secondary" onPress={close}>Cancel</Button>
          {!card && <Button variant="secondary" isDisabled={!canSave} onPress={() => void save(true)}>Save and add another</Button>}
          <Button isDisabled={!canSave} onPress={() => void save(false)}>Save</Button>
        </div>
        {card && (
          <div className="bk-editor-more">
            <PauseButton {...pause} />
            <RACButton className="bk-textaction is-danger" isDisabled={busy} onPress={() => void remove()}>Delete card</RACButton>
          </div>
        )}
      </div>
    </Sheet>
  );
}
