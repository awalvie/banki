import { useState } from "react";
import { toast } from "sonner";
import { Input, Label, ListBox, ListBoxItem, Popover, Select, SelectValue, TextArea, TextField, Button as RACButton } from "react-aria-components";
import { Button } from "../../components/Button";
import { Confirm, Sheet } from "./ui";
import { useStore } from "./store";

export type EditorProps = {
  mode: "add" | "edit" | "readonly";
  deckId: string;
  index?: number;
  /** read-only text, shown when banki cannot edit the card */
  text?: { front: string; back: string };
  onClose: () => void;
};

/** One sentence, from the same value the list shows. */
const nextNote = (next: string) => (next === "today" ? "Due today." : next === "new" ? "New card, not seen yet." : `Next review ${next}.`);

export function CardEditor({ mode, deckId, index, text, onClose }: EditorProps) {
  const st = useStore();
  const existing = mode === "edit" && index !== undefined ? st.deck(deckId)?.cards[index] : undefined;
  const [front, setFront] = useState(existing?.front ?? "");
  const [back, setBack] = useState(existing?.back ?? "");
  const [target, setTarget] = useState(deckId);
  const [asking, setAsking] = useState(false);

  const dirty = mode === "add" ? front.trim() !== "" || back.trim() !== "" : front !== existing?.front || back !== existing?.back;
  const valid = front.trim() !== "" && back.trim() !== "";
  const errFront = front.trim() === "" && (mode === "edit" || back.trim() !== "");
  const errBack = back.trim() === "" && (mode === "edit" || front.trim() !== "");
  const close = () => (dirty && mode === "add" ? setAsking(true) : onClose());

  const save = (another: boolean) => {
    if (!valid) return;
    if (mode === "add") st.addCard(target, { front: front.trim(), back: back.trim() });
    else if (index !== undefined) st.editCard(deckId, index, { front: front.trim(), back: back.trim() });
    toast("Card saved");
    if (another) {
      setFront("");
      setBack("");
    } else onClose();
  };

  if (mode === "readonly") {
    return (
      <Sheet isOpen title="Card" onClose={onClose} full>
        <div className="fl-form">
          <div className="fl-readonly">
            <div className="fl-ro-front">{text?.front}</div>
            <div className="fl-ro-back">{text?.back}</div>
          </div>
          <p className="fl-note">Banki can’t edit this card type yet.</p>
          <div className="fl-dialog-actions"><Button onPress={onClose}>Close</Button></div>
        </div>
      </Sheet>
    );
  }

  return (
    <>
      <Sheet isOpen title={mode === "add" ? "Add card" : "Edit card"} onClose={close} full>
        <form
          className="fl-form"
          onSubmit={(e) => { e.preventDefault(); save(false); }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              save(e.shiftKey);
            }
          }}
        >
          {mode === "add" && (
            <Select className="fl-field" selectedKey={target} onSelectionChange={(k) => setTarget(String(k))}>
              <Label>Deck</Label>
              <RACButton className="fl-select">
                <SelectValue />
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
              </RACButton>
              <Popover className="fl-pop">
                <ListBox className="fl-menu">
                  {st.decks.map((d) => <ListBoxItem key={d.id} id={d.id} className="fl-item" textValue={d.name}>{d.emoji} {d.name}</ListBoxItem>)}
                </ListBox>
              </Popover>
            </Select>
          )}
          <TextField className="fl-field" value={front} onChange={setFront} autoFocus isInvalid={errFront}>
            <Label>Front</Label>
            <Input />
            {errFront && <span className="fl-err">Write something on the front.</span>}
          </TextField>
          <TextField className="fl-field" value={back} onChange={setBack} isInvalid={errBack}>
            <Label>Back</Label>
            <TextArea rows={3} />
            {errBack && <span className="fl-err">Write something on the back.</span>}
          </TextField>
          {mode === "edit" && existing && <p className="fl-note">{nextNote(existing.next)}</p>}
          <div className="fl-dialog-actions fl-editor-actions">
            <span className="fl-grow" />
            <Button variant="secondary" onPress={close}>Cancel</Button>
            {mode === "add" && <Button variant="secondary" isDisabled={!valid} onPress={() => save(true)}>Save and add another</Button>}
            <Button type="submit" isDisabled={!valid}>Save</Button>
          </div>
          {mode === "edit" && index !== undefined && (
            <div className="fl-editor-danger">
              <RACButton className="fl-delete" onPress={() => { st.deleteCard(deckId, index); onClose(); }}>Delete card</RACButton>
            </div>
          )}
        </form>
      </Sheet>
      <Confirm
        isOpen={asking}
        title="Discard this card?"
        confirm="Discard"
        cancel="Keep editing"
        onConfirm={() => { setAsking(false); onClose(); }}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
