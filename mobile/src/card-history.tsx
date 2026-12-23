import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import type { HistoryEntry } from "../../app/src/engine";
import { dayText, entryText, FIRST } from "../../app/src/shell/history-words";
import { useEngine } from "./engine-context";
import { TextAction } from "./field";
import { font, useTheme } from "./theme";

/** The History button of the card editor, closed at first. A card with no history has none. */
export function CardHistory({ cardId }: { cardId: number }) {
  const { c, s } = useTheme();
  const { engine, decks } = useEngine();
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  // The decks are read again after every change, so the log is too.
  useEffect(() => {
    if (!engine) return;
    let live = true;
    engine.cardHistory(cardId).then((found) => live && setEntries(found), (e) => console.error(e));
    return () => void (live = false);
  }, [engine, cardId, decks]);
  if (entries.length === 0) return null;
  const now = Date.now();
  const look = { fontFamily: font.ui, fontSize: s.textSm, color: c.text } as const;
  return (
    <View style={{ alignSelf: "stretch" }}>
      <TextAction label="History" expanded={open} onPress={() => setOpen(!open)} />
      {open && (
        <View accessibilityLabel="History" style={{ gap: s.space2, paddingBottom: s.space2 }}>
          {(all ? entries : entries.slice(0, FIRST)).map((entry, i) => (
            <View key={i} accessible style={{ flexDirection: "row", flexWrap: "wrap", columnGap: s.space3 }}>
              {/* Dates of the same width, so the ratings line up. */}
              <Text style={[look, { minWidth: 72, color: c.textMuted, fontVariant: ["tabular-nums"] }]}>{dayText(entry.at, now)}</Text>
              <Text style={look}>{entryText(entry)}</Text>
            </View>
          ))}
          {!all && entries.length > FIRST && <TextAction label={`Show all ${entries.length}`} onPress={() => setAll(true)} />}
        </View>
      )}
    </View>
  );
}
