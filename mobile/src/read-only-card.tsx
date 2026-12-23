import { useState } from "react";
import { Text, View } from "react-native";
import { flatDecks, parseTags, type Card } from "../../app/src/engine";
import { movedText } from "../../app/src/shell/card-actions";
import { failedLine } from "../../app/src/shell/failed";
import { CardActions, useOffer, usePause, useStartAgain } from "./card-more";
import { plainText } from "./card-text";
import { DeckField, DeckList } from "./deck-picker";
import { useEngine } from "./engine-context";
import { TagsField } from "./field";
import { Sheet, SheetText } from "./sheet";
import { font, useTheme } from "./theme";
import { useToast } from "./toast";
import { Pill } from "./ui";

/** A card banki cannot edit: its text, no fields, one line why (app/src/shell/editor.tsx). */
export function ReadOnlyCard({ card, onClose, onRestored }: { card: Card; onClose: () => void; onRestored?: () => void }) {
  const { c, s } = useTheme();
  const pause = usePause(card, onClose, onRestored);
  const restart = useStartAgain(card, onClose, onRestored);
  const { decks, change } = useEngine();
  const toast = useToast();
  const offer = useOffer();
  const flat = flatDecks(decks);
  const [savedTags, setSavedTags] = useState(card.tags.join(" "));
  const [tags, setTags] = useState(savedTags);
  const saveTags = async () => {
    try {
      const saved = await change((e) => e.editCard(card.id, { tags: parseTags(tags) }));
      setSavedTags(saved.tags.join(" "));
      setTags(saved.tags.join(" "));
      toast("Card saved.");
    } catch (e) {
      console.error(e);
      toast(failedLine(e, "banki couldn't save the card."));
    }
  };
  const [deckId, setDeckId] = useState(card.deckId);
  const [choosing, setChoosing] = useState(false);
  // There is no Save here, so a new deck moves the card at once.
  const move = async (to: number) => {
    setChoosing(false);
    if (to === deckId) return;
    try {
      const from = deckId;
      const moved = await change((e) => e.moveCards([card.id], to));
      setDeckId(to);
      offer(movedText(flat, to, moved.ids.length), moved.undo, "banki couldn't move the card back.", () => setDeckId(from));
    } catch (e) {
      console.error(e);
      toast(failedLine(e, "banki couldn't move the card."));
    }
  };
  if (choosing) {
    return (
      <Sheet open title="Deck" onClose={() => setChoosing(false)}>
        <DeckList decks={flat} chosen={deckId} onPick={(d) => d && void move(d.id)} />
      </Sheet>
    );
  }
  return (
    <Sheet open title="Card" onClose={onClose}>
      <DeckField decks={flat} value={deckId} onPress={() => setChoosing(true)} />
      <View style={{ gap: s.space3, padding: s.space5, backgroundColor: c.bg, borderRadius: s.radiusLg }}>
        <Text style={{ fontFamily: font.display, fontSize: s.textLg, color: c.text }}>{plainText(card.front)}</Text>
        {card.back !== "" && <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.textMuted }}>{plainText(card.back)}</Text>}
      </View>
      <SheetText>banki can't edit this card type yet.</SheetText>
      <TagsField value={tags} onChange={setTags} />
      {parseTags(tags).join(" ") !== savedTags && <Pill primary={false} label="Save tags" onPress={() => void saveTags()} />}
      <Pill label="Close" onPress={onClose} />
      <CardActions card={card} pause={pause} restart={restart} />
    </Sheet>
  );
}
