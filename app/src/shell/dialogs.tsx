import { useState } from "react";
import { Input, Label, TextField } from "react-aria-components";
import { Button } from "../components/Button";
import { Sheet } from "./Sheet";

export function NameDialog({
  title, cta, onSave, onClose,
}: { title: string; cta: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const ok = name.trim().length > 0;
  return (
    <Sheet isOpen title={title} onClose={onClose}>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(name.trim()); }}>
        <TextField className="bk-field" value={name} onChange={setName} autoFocus>
          <Label>Name</Label>
          <Input />
        </TextField>
        <div className="bk-dialog-actions">
          <Button variant="secondary" onPress={onClose}>Cancel</Button>
          <Button type="submit" isDisabled={!ok}>{cta}</Button>
        </div>
      </form>
    </Sheet>
  );
}

const KEYS: [string, [string, string][]][] = [
  ["Everywhere", [["?", "This list"]]],
  ["Decks", [["Up / Down", "Move"], ["Enter", "Study"], ["→", "Open deck, or the sub-decks of a parent"], ["←", "Close the sub-decks"], ["N", "Add card"], ["I", "Import"]]],
  ["Deck", [["/", "Search cards"], ["N", "Add card"], ["S", "Study"], ["Esc", "Clear search, then back"]]],
  ["Review", [["Space", "Show answer"], ["1–4", "Rate"], ["Z", "Undo"], ["E", "Edit card"], ["R", "Replay sound"], ["Esc", "Leave"]]],
  ["Done for today", [["Enter", "Back to decks"], ["Z", "Undo"]]],
  ["Card editor", [["Ctrl+Enter", "Save"], ["Ctrl+Shift+Enter", "Save and add another"], ["Esc", "Close"]]],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Sheet isOpen title="Keyboard shortcuts" onClose={onClose}>
      <div className="bk-keys">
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
      <div className="bk-form">
        <p className="bk-dialog-body">Your Anki decks and progress, without Anki's UI. Free, open source, no account. Your data stays on your device.</p>
        <dl className="bk-about">
          <div><dt>Version</dt><dd>0.0.0</dd></div>
          <div><dt>Source</dt><dd><a href="https://github.com/awalvie/banki">github.com/awalvie/banki</a></dd></div>
        </dl>
        <div className="bk-dialog-actions"><Button variant="secondary" onPress={onClose}>Close</Button></div>
      </div>
    </Sheet>
  );
}
