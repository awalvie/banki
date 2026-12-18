import { useState } from "react";
import { Input, Label, NumberField, TextField } from "react-aria-components";
import { Button } from "../../components/Button";
import { Cover, Sheet } from "./ui";
import type { CoverId, Deck } from "./store";

export function NameDialog({ title, initial = "", cta, onSave, onClose }: { title: string; initial?: string; cta: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const ok = name.trim().length > 0;
  return (
    <Sheet isOpen title={title} onClose={onClose}>
      <form className="fl-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(name.trim()); }}>
        <TextField className="fl-field" value={name} onChange={setName} autoFocus>
          <Label>Name</Label>
          <Input />
        </TextField>
        <div className="fl-dialog-actions">
          <Button variant="secondary" onPress={onClose}>Cancel</Button>
          <Button type="submit" isDisabled={!ok}>{cta}</Button>
        </div>
      </form>
    </Sheet>
  );
}

const EMOJI = ["🇳🇴", "🌍", "🐹", "📚", "🧠", "🎸", "🍜", "🔭"];
const COVERS: CoverId[] = ["sun", "mist", "peach"];

export function CoverDialog({ deck, onSave, onClose }: { deck: Deck; onSave: (c: { cover: CoverId; emoji: string }) => void; onClose: () => void }) {
  const [cover, setCover] = useState(deck.cover);
  const [emoji, setEmoji] = useState(deck.emoji);
  return (
    <Sheet isOpen title="Change cover" onClose={onClose}>
      <div className="fl-form">
        <p className="fl-field-label" id="pick-scene">Scene</p>
        <div className="fl-pick-covers" role="radiogroup" aria-labelledby="pick-scene">
          {COVERS.map((c) => (
            <button key={c} role="radio" aria-checked={cover === c} aria-label={`Drawing ${c}`} className="fl-pick" onClick={() => setCover(c)}>
              <Cover cover={c} />
            </button>
          ))}
        </div>
        <p className="fl-field-label" id="pick-icon">Icon</p>
        <div className="fl-pick-emoji" role="radiogroup" aria-labelledby="pick-icon">
          {EMOJI.map((e) => (
            <button key={e} role="radio" aria-checked={emoji === e} className="fl-pick fl-pick-e" onClick={() => setEmoji(e)}>{e}</button>
          ))}
        </div>
        <div className="fl-dialog-actions">
          <Button variant="secondary" onPress={onClose}>Cancel</Button>
          <Button onPress={() => onSave({ cover, emoji })}>Save</Button>
        </div>
      </div>
    </Sheet>
  );
}

export function PerDayDialog({ deck, onSave, onClose }: { deck: Deck; onSave: (n: number) => void; onClose: () => void }) {
  const [n, setN] = useState(deck.perDay);
  return (
    <Sheet isOpen title={deck.name} onClose={onClose}>
      <form className="fl-form" onSubmit={(e) => { e.preventDefault(); onSave(n); }}>
        <NumberField className="fl-field is-narrow" value={n} onChange={(v) => setN(Number.isNaN(v) ? 0 : v)} minValue={0} maxValue={200} autoFocus>
          <Label>New cards a day</Label>
          <Input />
        </NumberField>
        <div className="fl-dialog-actions">
          <Button variant="secondary" onPress={onClose}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Sheet>
  );
}

const KEYS: [string, [string, string][]][] = [
  ["Everywhere", [["Ctrl+K", "Command menu"], ["?", "This list"]]],
  ["Decks", [["Up / Down", "Move"], ["Enter", "Study"], ["→", "Open deck"], ["N", "Add card"], ["I", "Import"]]],
  ["Review", [["Space", "Show answer"], ["1–4", "Again, Hard, Good, Easy"], ["Z", "Undo"], ["E", "Edit card"], ["Esc", "Exit"]]],
  ["Deck", [["/", "Search"], ["Enter", "Edit card"], ["S", "Study"], ["N", "Add card"]]],
  ["Editor", [["Tab", "Next field"], ["Ctrl+Enter", "Save"], ["Esc", "Cancel"]]],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Sheet isOpen title="Keyboard shortcuts" onClose={onClose}>
      <div className="fl-keys">
        {KEYS.map(([group, rows]) => (
          <section key={group}>
            <h3>{group}</h3>
            <dl>
              {rows.map(([k, d]) => (
                <div key={k}><dt><kbd>{k}</kbd></dt><dd>{d}</dd></div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Sheet>
  );
}

export function AboutDialog({ onClose }: { onClose: () => void }) {
  return (
    <Sheet isOpen title="About banki" onClose={onClose}>
      <div className="fl-form">
        <p className="fl-dialog-body">Your Anki decks and progress, without Anki’s UI. Free, open source, no account. Your data stays on your device.</p>
        <dl className="fl-about">
          <div><dt>Version</dt><dd>0.0.0</dd></div>
          <div><dt>Source</dt><dd><a href="https://github.com/awalvie/banki">github.com/awalvie/banki</a></dd></div>
        </dl>
        <div className="fl-dialog-actions"><Button variant="secondary" onPress={onClose}>Close</Button></div>
      </div>
    </Sheet>
  );
}
