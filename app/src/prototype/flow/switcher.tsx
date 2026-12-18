import { useState } from "react";
import type { Mode } from "./store";

type Item = [label: string, path: string, mode?: Mode];
const GROUPS: [string, Item[]][] = [
  ["Decks", [
    ["First run (empty)", "/decks/empty", "empty"],
    ["List", "/decks"],
    ["Nothing due", "/decks/idle", "idle"],
    ["Backup panel", "/decks/backup"],
    ["New deck name", "/decks/new"],
  ]],
  ["Import", [
    ["Ready", "/import"],
    ["Working", "/import/working"],
    ["Result", "/import/result"],
    ["Result with notes", "/import/result-notes"],
    ["Result, no history", "/import/result-nohistory"],
    ["Not an Anki deck", "/import/error"],
    ["Broken file", "/import/broken"],
    ["Already here", "/import/exists"],
  ]],
  ["Review", [
    ["Front", "/review/norsk"],
    ["Answer", "/review/norsk/answer"],
    ["Cloze (read-only)", "/review/norsk/cloze"],
    ["Cloze answer", "/review/norsk/cloze-answer"],
    ["Edit card", "/review/norsk/edit"],
    ["Can't show", "/review/norsk/cantshow"],
  ]],
  ["Done", [
    ["Other decks due", "/done"],
    ["Nothing more", "/done/last"],
  ]],
  ["Deck", [
    ["Card list", "/deck/norsk"],
    ["Empty deck", "/deck/go/empty"],
    ["No match", "/deck/norsk/nomatch"],
    ["⋯ menu", "/deck/norsk/menu"],
    ["Delete deck", "/deck/norsk/delete"],
    ["Rename", "/deck/norsk/rename"],
    ["Change cover", "/deck/norsk/cover"],
    ["New cards a day", "/deck/norsk/perday"],
  ]],
  ["Card editor", [
    ["Add", "/deck/norsk/add"],
    ["Edit", "/deck/norsk/edit/0"],
  ]],
];

/** Dev switcher: jump to any screen or state. Hide it with ?nobar. */
export function Switcher({ jump }: { jump: (path: string, mode?: Mode) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="fl-switch">
      {open && (
        <div className="fl-switch-panel">
          <p className="fl-switch-note">Prototype. Data is in memory only. "Choose a file" always picks Norsk ord.apkg.</p>
          {GROUPS.map(([g, items]) => (
            <div key={g}>
              <h4>{g}</h4>
              <div className="fl-switch-items">
                {items.map(([label, path, mode]) => (
                  <button key={path} onClick={() => { jump(path, mode); setOpen(false); }}>{label}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <button className="fl-switch-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? "Close" : "Screens"}
      </button>
    </div>
  );
}
