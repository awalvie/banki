import { useState } from "react";
import { Input, Label, TextField } from "react-aria-components";
import { Button } from "../components/Button";
import { MAX_NAME } from "../engine";
import { usePwa } from "./pwa";
import { Sheet } from "./Sheet";

export function NameDialog({
  title, cta, onSave, onClose,
}: { title: string; cta: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const ok = name.trim().length > 0;
  return (
    <Sheet isOpen title={title} onClose={onClose}>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(name.trim()); }}>
        <TextField className="bk-field" value={name} onChange={setName} maxLength={MAX_NAME} autoFocus>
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

export function ShortcutsDialog({ groups, isOpen, onClose }: { groups: [group: string, rows: [key: string, does: string][]][]; isOpen: boolean; onClose: () => void }) {
  return (
    <Sheet isOpen={isOpen} title="Keyboard shortcuts" onClose={onClose}>
      {/* The list scrolls and holds no control, so it takes focus itself. */}
      <div className="bk-keys" tabIndex={0} data-uicheck-prose>
        {groups.map(([group, rows]) => (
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
  const { install, iosHint } = usePwa();
  return (
    <Sheet isOpen title="About banki" onClose={onClose}>
      <div className="bk-form">
        {/* An iPhone gets how to install in place of the intro, to keep the sheet short. */}
        <p className="bk-dialog-body">{iosHint ? "To install: tap Share, then Add to Home Screen. Install first, then import." : "Anki decks and progress, free and open source. No account: your data stays on your device."}</p>
        <dl className="bk-about">
          <div><dt>Version</dt><dd>{__VERSION__}</dd></div>
          <div><dt>Source</dt><dd><a href="https://github.com/awalvie/banki">github.com/awalvie/banki</a></dd></div>
        </dl>
        {/* A new window: an installed app has no Back button on a text file. */}
        <p className="bk-about-more"><a href="./licences.txt" target="_blank" rel="noopener">Licences of code and fonts</a></p>
        <div className="bk-dialog-actions">
          <Button variant="secondary" onPress={onClose}>Close</Button>
          {install && <Button onPress={install}>Install banki</Button>}
        </div>
      </div>
    </Sheet>
  );
}
