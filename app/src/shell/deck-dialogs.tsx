import { useState } from "react";
import { Input, Label, NumberField, Radio, RadioGroup, TextField } from "react-aria-components";
import { Button } from "../components/Button";
import { Cover } from "../components/Cover";
import { COVERS, EMOJI, type CoverId, type Deck } from "../engine";
import { Sheet } from "./Sheet";

const COVER_LABEL: Record<CoverId, string> = { sun: "Sun", mist: "Mist", peach: "Peach" };

type DialogProps = { onClose: () => void };

function Actions({ onClose, cta, isDisabled, danger }: { onClose: () => void; cta: string; isDisabled?: boolean; danger?: boolean }) {
  return (
    <div className={`bk-dialog-actions${danger ? " is-danger" : ""}`}>
      <Button variant="secondary" autoFocus={danger} onPress={onClose}>Cancel</Button>
      <Button type="submit" isDisabled={isDisabled}>{cta}</Button>
    </div>
  );
}

export function RenameDialog({ deck, onSave, onClose }: DialogProps & { deck: Deck; onSave: (name: string) => void }) {
  const [name, setName] = useState(deck.name);
  const ok = name.trim().length > 0;
  return (
    <Sheet isOpen title="Rename deck" onClose={onClose}>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(name.trim()); }}>
        <TextField className="bk-field" value={name} onChange={setName} autoFocus>
          <Label>Name</Label>
          <Input />
        </TextField>
        <Actions onClose={onClose} cta="Save" isDisabled={!ok} />
      </form>
    </Sheet>
  );
}

export function CoverDialog({ deck, onSave, onClose }: DialogProps & { deck: Deck; onSave: (c: { cover: CoverId; emoji: string }) => void }) {
  const [cover, setCover] = useState<CoverId>(deck.cover);
  const [emoji, setEmoji] = useState(deck.emoji);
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
        <RadioGroup className="bk-field" value={emoji} onChange={setEmoji} orientation="horizontal">
          <Label className="bk-field-label">Emoji</Label>
          <div className="bk-pick-emoji">
            {EMOJI.map((e) => (
              <Radio key={e.emoji} value={e.emoji} className="bk-pick bk-pick-e" aria-label={e.label}>{e.emoji}</Radio>
            ))}
          </div>
        </RadioGroup>
        <Actions onClose={onClose} cta="Save" />
      </form>
    </Sheet>
  );
}

export function PerDayDialog({ deck, onSave, onClose }: DialogProps & { deck: Deck; onSave: (count: number) => void }) {
  const [count, setCount] = useState(deck.newPerDay);
  const ok = !Number.isNaN(count);
  return (
    <Sheet isOpen title={deck.name} onClose={onClose}>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(count); }}>
        <NumberField className="bk-field is-narrow" value={count} onChange={setCount} minValue={0} formatOptions={{ maximumFractionDigits: 0 }} autoFocus>
          <Label>New cards a day</Label>
          <Input />
        </NumberField>
        <Actions onClose={onClose} cta="Save" isDisabled={!ok} />
      </form>
    </Sheet>
  );
}

export function DeleteDialog({ deck, onConfirm, onClose }: DialogProps & { deck: Deck; onConfirm: () => void }) {
  return (
    <Sheet isOpen title={`Delete ${deck.name}?`} onClose={onClose} alert>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); onConfirm(); }}>
        <p className="bk-dialog-body">Its {deck.cards.toLocaleString("en")} {deck.cards === 1 ? "card goes" : "cards go"} too.</p>
        <Actions onClose={onClose} cta="Delete" danger />
      </form>
    </Sheet>
  );
}
