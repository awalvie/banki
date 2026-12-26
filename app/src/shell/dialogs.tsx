import { Fragment, useRef, useState } from "react";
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

type ShortcutGroup = [group: string, rows: [key: string, does: string][]];

const ARROW: Record<string, string> = { Up: "↑", Down: "↓" };

/** A key name as key caps, one for each key: "Ctrl+Z" is two, "1–4" is four, "Space / Shift+↓" is one or two. */
export function capsOf(label: string): string[][] {
  const range = /^(\d)–(\d)$/.exec(label);
  if (range) return Array.from({ length: +range[2]! - +range[1]! + 1 }, (_, i) => [`${+range[1]! + i}`]);
  return label.split(" / ").map((one) => one.split("+").map((key) => ARROW[key] ?? key));
}

function KeyCaps({ label }: { label: string }) {
  const ways = capsOf(label);
  // Keys that sit side by side on a keyboard need no word between them.
  const row = ways.every((keys) => keys.length === 1 && /^[\d←→↑↓]$/.test(keys[0]!));
  return (
    <>
      <span className="bk-sr">{label}</span>
      <span className="bk-caps" aria-hidden="true">
        {ways.map((keys, i) => (
          <Fragment key={i}>
            {i > 0 && !row && <span className="bk-caps-or">or</span>}
            {keys.map((key) => <kbd key={key} className="bk-cap">{key}</kbd>)}
          </Fragment>
        ))}
      </span>
    </>
  );
}

/** The keys of the screen you are on and the ones that work everywhere. A button shows every screen. */
function ShortcutList({ groups, here }: { groups: ShortcutGroup[]; here: string | null }) {
  const [all, setAll] = useState(here === null);
  const list = useRef<HTMLDivElement>(null);
  // The button is gone after its press: the list takes the focus.
  const showAll = () => {
    setAll(true);
    list.current?.focus();
  };
  const shown = all ? groups : [here, "Everywhere"].flatMap((name) => groups.filter(([group]) => group === name));
  return (
    <>
      {/* The list scrolls and holds no control, so it takes focus itself. */}
      <div ref={list} className={`bk-keys${all ? " is-all" : ""}`} tabIndex={0} data-uicheck-prose>
        {shown.map(([group, rows]) => (
          <section key={group}>
            <h3>{group}</h3>
            <dl>
              {rows.map(([k, d]) => (
                <div key={k}><dt><KeyCaps label={k} /></dt><dd>{d}</dd></div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      {!all && (
        <div className="bk-dialog-actions">
          <Button variant="secondary" onPress={showAll}>All shortcuts</Button>
        </div>
      )}
    </>
  );
}

/** `here`: the group of the screen you are on, or null for a screen with next to no keys. */
export function ShortcutsDialog({ groups, here, isOpen, onClose }: { groups: ShortcutGroup[]; here: string | null; isOpen: boolean; onClose: () => void }) {
  return (
    <Sheet isOpen={isOpen} title="Keyboard shortcuts" onClose={onClose}>
      <ShortcutList groups={groups} here={here} />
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
