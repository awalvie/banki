import { useEffect, useState } from "react";
import { View } from "react-native";
import { parseTags } from "../../app/src/engine";
import { cardCount } from "../../app/src/shell/format";
import { useEngine } from "./engine-context";
import { Field } from "./field";
import { IconClose } from "./icons";
import { Sheet, SheetText } from "./sheet";
import { useTheme } from "./theme";
import { ButtonRow, Chip, Pill } from "./ui";

/** Add tags to the selected cards, or take off one that they have (app/src/shell/tags-sheet.tsx). */
export function TagsSheet({ cardIds, onAdd, onRemove, onClose }: { cardIds: number[]; onAdd: (tags: string[]) => void; onRemove: (tag: string) => void; onClose: () => void }) {
  const { c, s } = useTheme();
  const { engine } = useEngine();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ tags: string[]; others: number } | null>(null);
  const tags = parseTags(text);

  useEffect(() => {
    let live = true;
    engine?.tagsOf(cardIds).then((t) => live && setFound(t), (e) => console.error(e));
    return () => void (live = false);
    // The selection does not change while the sheet is open.
  }, [engine]);

  const add = () => {
    if (tags.length > 0) onAdd(tags);
  };

  return (
    <Sheet open title={`Tags for ${cardCount(cardIds.length)}`} onClose={onClose}>
      <Field label="Add tags" placeholder="Spaces between tags" placeholderTextColor={c.textMuted} value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} returnKeyType="done" onSubmitEditing={add} />
      {found && found.tags.length > 0 && (
        <View accessibilityLabel="Tags on these cards" style={{ flexDirection: "row", flexWrap: "wrap", gap: s.space2 }}>
          {found.tags.map((tag) => (
            <Chip key={tag} role="button" label={tag} name={`Remove ${tag}`} on={false} onPress={() => onRemove(tag)}>
              <IconClose color={c.text} size={14} />
            </Chip>
          ))}
        </View>
      )}
      {!!found?.others && <SheetText>Cards from the same note change too.</SheetText>}
      <ButtonRow>
        <Pill primary={false} label="Cancel" onPress={onClose} style={{ flex: 1 }} />
        <Pill label="Add" disabled={tags.length === 0} onPress={add} style={{ flex: 1 }} />
      </ButtonRow>
    </Sheet>
  );
}
