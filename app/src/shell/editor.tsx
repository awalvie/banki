import { useRef, useState } from "react";
import {
  Button as RACButton, Input, Label, ListBox, ListBoxItem, Popover, Select, SelectValue, TextArea, TextField,
} from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { canEdit, type Card } from "../engine";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { nextReview, pathLabel } from "./format";
import { defineKeys, useKeys } from "./keys";
import { CardContent } from "./CardContent";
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

/** Add a card (no `card`) or edit one. A card banki cannot edit opens read-only. `onClose` leaves the editor. */
export function CardEditor(props: EditorProps) {
  return props.card && !canEdit(props.card) ? <ReadOnlyCard card={props.card} onClose={props.onClose} /> : <CardForm {...props} />;
}

/** A card banki cannot edit: its text, no fields, no keys, one line why. */
function ReadOnlyCard({ card, onClose }: { card: Card; onClose: () => void }) {
  return (
    <Sheet isOpen title="Card" onClose={onClose}>
      <div className="bk-form">
        <div className="bk-readonly">
          <CardContent className="bk-ro-front" html={card.front} />
          {card.back !== "" && <CardContent className="bk-ro-back" html={card.back} />}
        </div>
        <p className="bk-note">{card.kind === "cloze" ? "banki can't edit cloze cards yet." : "banki can't edit this card type yet."}</p>
        <div className="bk-dialog-actions"><Button onPress={onClose}>Close</Button></div>
      </div>
    </Sheet>
  );
}

function CardForm({ deckId, card, onClose }: EditorProps) {
  const { flat, engine, change } = useEngine();
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [target, setTarget] = useState(deckId);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const frontField = useRef<HTMLInputElement>(null);

  const filled = front.trim() !== "" && back.trim() !== "";
  const canSave = filled && !busy && !asking && engine !== null;
  const showFront = front.trim() === "" && (card !== undefined || back.trim() !== "");
  const showBack = back.trim() === "" && (card !== undefined || front.trim() !== "");
  // Any unsaved change asks before it is thrown away.
  const dirty = front !== (card?.front ?? "") || back !== (card?.back ?? "");

  const close = () => {
    if (asking) setAsking(false);
    else if (dirty) setAsking(true);
    else onClose();
  };

  const save = async (another: boolean) => {
    if (!canSave) return;
    setBusy(true);
    try {
      await change((e) => (card ? e.editCard(card.id, { front, back }) : e.addCard(target, { front, back })));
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
        <div className="bk-dialog-actions">
          <Button variant="secondary" onPress={() => setAsking(false)}>Keep editing</Button>
          <Button onPress={onClose}>Discard</Button>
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
        <TextField className="bk-field" value={front} onChange={setFront} autoFocus isInvalid={showFront}>
          <Label>Front</Label>
          <Input ref={frontField} />
          {showFront && <span className="bk-err">Write something on the front.</span>}
        </TextField>
        <TextField className="bk-field" value={back} onChange={setBack} isInvalid={showBack}>
          <Label>Back</Label>
          <TextArea rows={3} />
          {showBack && <span className="bk-err">Write something on the back.</span>}
        </TextField>
        {card?.linked && <p className="bk-note">Both cards change when you save.</p>}
        {card && <p className="bk-note">{nextNote(card, Date.now())}</p>}
        <div className="bk-dialog-actions bk-editor-actions">
          <Button variant="secondary" onPress={close}>Cancel</Button>
          {!card && <Button variant="secondary" isDisabled={!canSave} onPress={() => void save(true)}>Save and add another</Button>}
          <Button isDisabled={!canSave} onPress={() => void save(false)}>Save</Button>
        </div>
        {card && (
          <div className="bk-editor-danger">
            <RACButton className="bk-delete" isDisabled={busy} onPress={() => void remove()}>Delete card</RACButton>
          </div>
        )}
      </div>
    </Sheet>
  );
}
