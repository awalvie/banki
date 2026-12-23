import { ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import { MAX_TYPED, type Comparison } from "../../app/src/engine";
import { comparisonWords } from "../../app/src/shell/type-words";
import { font, useTheme } from "./theme";

// Type the answer in Review (app/src/shell/type-answer.tsx, ADR 0012).

/** The field over Show answer. The keyboard's Done shows the answer. */
export function TypeAnswer({ value, onChange, onShow }: { value: string; onChange: (value: string) => void; onShow: () => void }) {
  const { c, s, isDark } = useTheme();
  return (
    // No spelling help: it would give the answer, and some keyboards send the text away to check it.
    <TextInput
      accessibilityLabel="Your answer"
      placeholder="Type the answer"
      placeholderTextColor={c.textMuted}
      value={value}
      onChangeText={onChange}
      onSubmitEditing={onShow}
      maxLength={MAX_TYPED}
      autoCapitalize="none"
      autoComplete="off"
      autoCorrect={false}
      spellCheck={false}
      returnKeyType="done"
      cursorColor={c.accent}
      selectionHandleColor={c.accent}
      style={{ minHeight: s.controlH, paddingHorizontal: s.space4, paddingVertical: s.space2, borderRadius: s.radiusMd, backgroundColor: c.surface, borderWidth: isDark ? 1.5 : 0, borderColor: c.line, textAlign: "center", color: c.text, fontFamily: font.ui, fontSize: s.textMd }}
    />
  );
}

/**
 * What you typed, over the rate buttons: the card above shows the right answer. A wrong letter is struck through and
 * a hyphen stands for a missing one, so colour is not the only sign. `answer` is for a card that does not show it.
 */
export function Compared({ result, typed, answer, expected }: { result: Comparison; typed: string; /** The answer, when the card does not show it. */ answer?: string; expected: string }) {
  const { c, s } = useTheme();
  const { height } = useWindowDimensions();
  const line = { fontFamily: font.ui, fontSize: s.textLg, textAlign: "center", color: c.text } as const;
  return (
    <View accessible accessibilityLiveRegion="polite" accessibilityLabel={comparisonWords(result, typed, expected)}>
      <ScrollView style={{ maxHeight: height * 0.3, flexGrow: 0 }} contentContainerStyle={{ gap: s.space1 }}>
        {result.right ? (
          <Text style={{ fontFamily: font.display, fontSize: s.textMd, textAlign: "center", color: c.textMutedStrong }}>✓ Right</Text>
        ) : (
          <Text style={line}>
            {result.line.map((mark, i) =>
              mark.kind === "right" ? (
                <Text key={i}>{mark.text}</Text>
              ) : mark.kind === "wrong" ? (
                <Text key={i} style={{ color: c.dangerText, textDecorationLine: "line-through" }}>{mark.text}</Text>
              ) : (
                <Text key={i} style={{ fontFamily: font.displayBlack, textDecorationLine: "underline", letterSpacing: s.textLg * 0.1 }}>{mark.text}</Text>
              ),
            )}
          </Text>
        )}
        {!result.right && answer !== undefined && <Text style={line}>{answer}</Text>}
      </ScrollView>
    </View>
  );
}
