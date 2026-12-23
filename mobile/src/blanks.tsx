import { useState, type RefObject } from "react";
import { Pressable, Text, View } from "react-native";
import { clozeSpans, hideWords, setHint, showWords } from "../../app/src/engine";
import { CANNOT, hiddenWords, SELECT_FIRST } from "../../app/src/shell/blank-words";
import { Field, type Input } from "./field";
import { IconClose } from "./icons";
import { font, useTheme } from "./theme";
import { Quiet } from "./ui";

/** The words that are selected in a field, and the text they were selected in. */
export type Selected = { from: number; to: number; text: string } | null;

/** Hide this, Undo and one row for each blank of one field (app/src/shell/blanks.tsx). `next` is the number a new blank gets. */
export function Blanks({ inputRef, selected, value, onChange, next }: {
  inputRef: RefObject<Input | null>;
  selected: RefObject<Selected>;
  value: string;
  onChange: (text: string) => void;
  next: () => number;
}) {
  const { c, s } = useTheme();
  const [line, setLine] = useState("");
  // The text before and after each Hide this and each removed blank. Undo shows only while the text is as it was left.
  const [history, setHistory] = useState<{ before: string; after: string }[]>([]);
  const last = history.at(-1);

  const change = (after: string) => {
    setHistory((h) => [...h, { before: value, after }]);
    setLine("");
    onChange(after);
  };

  const hide = () => {
    const picked = selected.current;
    if (!picked || picked.text !== value || picked.from === picked.to) return setLine(SELECT_FIRST);
    const made = hideWords(value, picked.from, picked.to, next());
    if (!made) return setLine(CANNOT);
    selected.current = null;
    change(made.text);
    // After the field has the new text: the caret after the blank, to go on writing.
    setTimeout(() => inputRef.current?.setSelection(made.end, made.end), 50);
  };

  const { spans, unclosed } = clozeSpans(value);
  const error = { fontFamily: font.ui, fontSize: s.textSm, color: c.dangerText } as const;
  return (
    <View style={{ gap: s.space2 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s.space2 }}>
        <Quiet label="Hide this" onPress={hide} style={{ paddingHorizontal: s.space4 }} />
        {last && last.after === value && (
          <Quiet label="Undo" style={{ paddingHorizontal: s.space4 }} onPress={() => {
            setHistory((h) => h.slice(0, -1));
            onChange(last.before);
          }} />
        )}
      </View>
      {line !== "" && <Text accessibilityRole="alert" style={error}>{line}</Text>}
      {unclosed > 0 && <Text style={error}>A blank has no end. Check the {"{{"} and {"}}"}.</Text>}
      {spans.map((span, i) => {
        const number = span.numbers.join(", ");
        const hidden = hiddenWords(value, span);
        return (
          <View key={i} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: s.space3, rowGap: s.space2 }}>
            <View importantForAccessibility="no-hide-descendants" style={{ minWidth: 28, minHeight: 28, paddingHorizontal: s.space1, borderRadius: s.radiusPill, alignItems: "center", justifyContent: "center", backgroundColor: c.bgSunk }}>
              <Text style={{ fontFamily: font.display, fontSize: s.textSm, color: c.text }}>{number}</Text>
            </View>
            <Text numberOfLines={1} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 72, fontFamily: font.ui, fontSize: s.textSm, color: c.text }}>{hidden}</Text>
            {span.tail && (
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 112 }}>
                <Field
                  hideLabel
                  label={`Hint for blank ${number}`}
                  placeholder="Hint"
                  value={span.hint ?? ""}
                  onChangeText={(hint) => {
                    const text = setHint(value, span.from, hint);
                    if (text !== null) onChange(text);
                  }}
                />
              </View>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove blank ${number}: ${hidden}`} onPress={() => change(showWords(value, span))} style={({ pressed }) => ({ marginLeft: "auto", width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? c.line : "transparent" })}>
              <IconClose color={c.text} />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
