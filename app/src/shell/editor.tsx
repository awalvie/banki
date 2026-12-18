import { useRef, useState } from "react";
import { Button as RACButton, Input, Label, TextArea, TextField } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import type { Card } from "../engine";
import { useEngine } from "./engine-context";
import { nextReview } from "./format";
import { useKeys } from "./keys";
import { Sheet } from "./Sheet";

/** One sentence from the same text the table shows. */
const nextNote = (card: Card, now: number) => {
  const next = nextReview(card, now);
  return next === "new" ? "New card, not seen yet." : next === "today" ? "Due today." : `Next review ${next}.`;
};

/** Add a card (no `card`) or edit one. `onClose` leaves the editor. */
export function CardEditor({ deckId, card, onClose }: { deckId: number; card?: Card; onClose: () => void }) {
  const { cards } = useEngine();
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const frontField = useRef<HTMLInputElement>(null);

  const filled = front.trim() !== "" && back.trim() !== "";
  const canSave = filled && !busy && !asking;
  const showFront = front.trim() === "" && (card !== undefined || back.trim() !== "");
  const showBack = back.trim() === "" && (card !== undefined || front.trim() !== "");
  // A new card with text in it asks before it is thrown away.
  const dirty = !card && (front.trim() !== "" || back.trim() !== "");

  const close = () => {
    if (asking) setAsking(false);
    else if (dirty) setAsking(true);
    else onClose();
  };

  const save = async (another: boolean) => {
    if (!cards || !canSave) return;
    setBusy(true);
    try {
      if (card) await cards.edit(card.id, { front, back });
      else await cards.add(deckId, { front, back });
    } catch (e) {
      console.error(e);
      toast.error("banki couldn't save the card.");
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
    if (!cards || !card || busy) return;
    setBusy(true);
    try {
      const deleted = await cards.remove(card.id);
      onClose();
      toast("Card deleted", {
        action: {
          label: "Undo",
          onClick: () => deleted.undo().catch((e) => {
            console.error(e);
            toast.error("banki couldn't bring the card back.");
          }),
        },
      });
    } catch (e) {
      console.error(e);
      toast.error("banki couldn't delete the card.");
      setBusy(false);
    }
  };

  useKeys(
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
