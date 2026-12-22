import { useState } from "react";
import { Input, Label, NumberField, Radio, RadioGroup, TextField } from "react-aria-components";
import { Button } from "../components/Button";
import { Cover } from "../components/Cover";
import { COVERS, EMOJI, MAX_NAME, type CoverId, type DeckNode, type EmojiId, type NewOrder } from "../engine";
import { COVER_LABEL, deleteDeckLine, EMOJI_LABEL } from "./deck-words";
import { Sheet } from "./Sheet";

type DialogProps = { onClose: () => void };

function Actions({ onClose, cta, isDisabled, danger }: { onClose: () => void; cta: string; isDisabled?: boolean; danger?: boolean }) {
  return (
    <div className={`bk-dialog-actions${danger ? " is-danger" : ""}`}>
      <Button variant="secondary" onPress={onClose}>Cancel</Button>
      <Button type="submit" isDisabled={isDisabled}>{cta}</Button>
    </div>
  );
}

export function RenameDialog({ deck, onSave, onClose }: DialogProps & { deck: DeckNode; onSave: (name: string) => void }) {
  const [name, setName] = useState(deck.name);
  const ok = name.trim().length > 0;
  return (
    <Sheet isOpen title="Rename deck" onClose={onClose}>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(name.trim()); }}>
        <TextField className="bk-field" value={name} onChange={setName} maxLength={MAX_NAME} autoFocus>
          <Label>Name</Label>
          <Input />
        </TextField>
        <Actions onClose={onClose} cta="Save" isDisabled={!ok} />
      </form>
    </Sheet>
  );
}

export function CoverDialog({ deck, onSave, onClose }: DialogProps & { deck: DeckNode; onSave: (c: { cover: CoverId; emoji: EmojiId }) => void }) {
  const [cover, setCover] = useState<CoverId>(deck.cover);
  const [emoji, setEmoji] = useState<EmojiId>(deck.emoji);
  return (
    <Sheet isOpen title="Change cover" onClose={onClose}>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); onSave({ cover, emoji }); }}>
        <RadioGroup className="bk-field" value={cover} onChange={(v) => setCover(v as CoverId)} orientation="horizontal">
          <Label className="bk-field-label">Drawing</Label>
          <div className="bk-pick-covers">
            {COVERS.map((c) => (
              <Radio key={c} value={c} className="bk-pick" aria-label={COVER_LABEL[c]}><Cover cover={c} /></Radio>
            ))}
          </div>
        </RadioGroup>
        <RadioGroup className="bk-field" value={emoji} onChange={(v) => setEmoji(v as EmojiId)} orientation="horizontal">
          <Label className="bk-field-label">Emoji</Label>
          <div className="bk-pick-emoji">
            {EMOJI.map((e) => (
              <Radio key={e} value={e} className="bk-pick bk-pick-e" aria-label={EMOJI_LABEL[e]}>{e}</Radio>
            ))}
          </div>
        </RadioGroup>
        <Actions onClose={onClose} cta="Save" />
      </form>
    </Sheet>
  );
}

const ORDERS: [NewOrder, string][] = [["added", "As added"], ["mixed", "Mixed"]];

export function PerDayDialog({ deck, onSave, onClose }: DialogProps & { deck: DeckNode; onSave: (count: number, order: NewOrder) => void }) {
  const [count, setCount] = useState(deck.newPerDay);
  const [order, setOrder] = useState(deck.newOrder);
  const ok = !Number.isNaN(count);
  return (
    <Sheet isOpen title={deck.name} onClose={onClose}>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(count, order); }}>
        <NumberField className="bk-field is-narrow" value={count} onChange={setCount} minValue={0} formatOptions={{ maximumFractionDigits: 0 }} autoFocus>
          <Label>New cards a day</Label>
          <Input />
        </NumberField>
        <RadioGroup className="bk-field" value={order} onChange={(v) => setOrder(v as NewOrder)} orientation="horizontal">
          <Label className="bk-field-label">Order of new cards</Label>
          <div className="bk-set-choices">
            {ORDERS.map(([id, label]) => <Radio key={id} value={id} className="bk-chip">{label}</Radio>)}
          </div>
        </RadioGroup>
        <Actions onClose={onClose} cta="Save" isDisabled={!ok} />
      </form>
    </Sheet>
  );
}

export function DeleteDialog({ deck, onConfirm, onClose }: DialogProps & { deck: DeckNode; onConfirm: () => void }) {
  return (
    <Sheet isOpen title={`Delete ${deck.name}?`} onClose={onClose} alert>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); onConfirm(); }}>
        {deleteDeckLine(deck) && <p className="bk-dialog-body">{deleteDeckLine(deck)}</p>}
        <Actions onClose={onClose} cta="Delete" danger />
      </form>
    </Sheet>
  );
}
