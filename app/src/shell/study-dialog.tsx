import { useState } from "react";
import { Button as RACButton, Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from "react-aria-components";
import { Button } from "../components/Button";
import { Switch } from "../components/Switch";
import type { DeckNode, StudyOptions } from "../engine";
import { Sheet } from "./Sheet";
import { languageName, languageTag, useVoices, voiceFor } from "./speech";
import "./deck-picker.css";
import "./study-dialog.css";

const OFF = "off";

/** The language of one side: the ones this device has a voice for, and the one that is saved. */
function Language({ label, value, onChange }: { label: string; value: string | null; onChange: (value: string | null) => void }) {
  const voices = useVoices();
  const tags = [...new Set(voices.map((v) => languageTag(v.lang)))];
  // A saved language with no voice here says why it gets no button.
  const missing = value !== null && !voiceFor(voices, value);
  const name = (id: string) => (missing && id === value ? `${languageName(id)} (no voice here)` : languageName(id));
  if (value !== null && !tags.includes(value)) tags.push(value);
  const items = [{ id: OFF, name: "Off" }, ...tags.map((id) => ({ id, name: name(id) })).sort((a, b) => a.name.localeCompare(b.name, "en"))];
  return (
    <Select className="bk-field" selectedKey={value ?? OFF} onSelectionChange={(key) => onChange(key === OFF ? null : String(key))}>
      <Label className="bk-label">{label}</Label>
      <RACButton className="bk-select">
        <SelectValue />
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
      </RACButton>
      <Popover className="bk-pop is-select bk-pick-pop">
        <ListBox className="bk-menu bk-decks" items={items}>
          {(item) => <ListBoxItem id={item.id} className="bk-item">{item.name}</ListBoxItem>}
        </ListBox>
      </Popover>
    </Select>
  );
}

export function StudyDialog({ deck, onSave, onClose }: { deck: DeckNode; onSave: (options: StudyOptions) => void; onClose: () => void }) {
  const [options, setOptions] = useState(deck.study);
  const voices = useVoices();
  const set = (change: Partial<StudyOptions>) => setOptions((o) => ({ ...o, ...change }));
  const inherited = deck.parentId !== null && deck.studyFrom !== deck.id;
  // With no voice and nothing saved, the lists would hold "Off" only.
  const lists = voices.length > 0 || deck.study.speakFront !== null || deck.study.speakBack !== null;
  return (
    <Sheet isOpen title="Type and read aloud" onClose={onClose}>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); onSave(options); }}>
        {inherited && <p className="bk-study-note">Same as the deck above. A change is for this deck and its sub-decks.</p>}
        <Switch isSelected={options.typeAnswer} onChange={(typeAnswer) => set({ typeAnswer })}>Type the answer</Switch>
        {lists && <Language label="Read the front in" value={options.speakFront} onChange={(speakFront) => set({ speakFront })} />}
        {lists && <Language label="Read the back in" value={options.speakBack} onChange={(speakBack) => set({ speakBack })} />}
        <p className="bk-study-note">{voices.length > 0 ? "Only voices on this device, so card text stays here." : "No voice here works offline. Sounds in cards still play."}</p>
        <Switch isSelected={options.speakAuto} onChange={(speakAuto) => set({ speakAuto })}>Play sound automatically</Switch>
        <div className="bk-dialog-actions">
          <Button variant="secondary" onPress={onClose}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Sheet>
  );
}
