import { useState } from "react";
import type { DeckNode, StudyOptions } from "../../app/src/engine";
import { Toggle } from "./field";
import { SheetText } from "./sheet";
import { ButtonRow, Pill } from "./ui";

/**
 * The "Type the answer" dialog of a deck (app/src/shell/study-dialog.tsx, ADR 0012). The phone cannot read aloud yet,
 * so the languages of a deck are not here. A save keeps them.
 */
export function StudyForm({ deck, onSave, onClose }: { deck: DeckNode; onSave: (options: StudyOptions) => void; onClose: () => void }) {
  const [options, setOptions] = useState(deck.study);
  const set = (change: Partial<StudyOptions>) => setOptions((o) => ({ ...o, ...change }));
  return (
    <>
      {deck.parentId !== null && deck.studyFrom !== deck.id && <SheetText>Same as the deck above. A change is for this deck and its sub-decks.</SheetText>}
      <Toggle label="Type the answer" value={options.typeAnswer} onChange={(typeAnswer) => set({ typeAnswer })} />
      <Toggle label="Play sound automatically" value={options.speakAuto} onChange={(speakAuto) => set({ speakAuto })} />
      <ButtonRow>
        <Pill primary={false} label="Cancel" onPress={onClose} style={{ flex: 1 }} />
        <Pill label="Save" onPress={() => onSave(options)} style={{ flex: 1 }} />
      </ButtonRow>
    </>
  );
}
