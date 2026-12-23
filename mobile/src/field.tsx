import { useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { Pressable, Text, TextInput, View, type TextInputProps } from "react-native";
import { IconCheck } from "./icons";
import { font, useTheme } from "./theme";

/** What a ref to a text box holds. */
export type Input = ComponentRef<typeof TextInput>;

/** A labelled text box of a sheet (.bk-field). */
export function Field({ ref, label, hideLabel = false, error, note, style, multiline, corner, onFocus, onBlur, ...props }: TextInputProps & { ref?: Ref<Input>; label: string; /** The label is for screen readers only. */ hideLabel?: boolean; error?: string; note?: string; /** Buttons in the corner of the box, 88 wide. */ corner?: ReactNode }) {
  const { c, s, isDark } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: s.space2 }}>
      {!hideLabel && <Text style={{ fontFamily: font.display, fontSize: s.textSm, color: c.text }}>{label}</Text>}
      <View>
      <TextInput
        // The phone's own colour is too faint to read in dark.
        placeholderTextColor={c.textMuted}
        {...props}
        ref={ref}
        multiline={multiline}
        accessibilityLabel={label}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        cursorColor={c.accent}
        selectionHandleColor={c.accent}
        style={[
          { minHeight: s.controlH, paddingHorizontal: s.space4, paddingVertical: s.space3, borderRadius: s.radiusMd, backgroundColor: isDark ? c.bgSunk : c.bg, color: c.text, fontFamily: font.ui, fontSize: s.textMd, borderWidth: 2, borderColor: error ? c.danger : focused ? c.focus : "transparent" },
          // A long field scrolls in its box, so the buttons stay near.
          multiline && { maxHeight: 160, textAlignVertical: "top" },
          corner != null && { paddingRight: 92 },
          style,
        ]}
      />
      {corner != null && <View style={{ position: "absolute", right: s.space1, bottom: (s.controlH - 44) / 2 }}>{corner}</View>}
      </View>
      {error && <Text accessibilityRole="alert" style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.dangerText }}>{error}</Text>}
      {note && <Text style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMuted }}>{note}</Text>}
    </View>
  );
}

/** A quiet text button (.bk-textaction). */
export function TextAction({ label, onPress, danger = false, disabled = false, expanded, icon }: { label: string; onPress: () => void; danger?: boolean; disabled?: boolean; /** The button opens a part under it. */ expanded?: boolean; icon?: ReactNode }) {
  const { c, s } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled, expanded }} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ minHeight: 44, minWidth: 44, flexDirection: "row", alignItems: "center", gap: s.space2, opacity: disabled ? 0.45 : pressed ? 0.7 : 1 })}>
      {icon}
      <Text style={{ flexShrink: 1, fontFamily: font.uiBold, fontSize: s.textMd, color: danger ? c.dangerText : c.text }}>{label}</Text>
    </Pressable>
  );
}

/** A checkbox with its words (.bk-check-line). */
export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const { c, s } = useTheme();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={label} onPress={() => onChange(!checked)} style={{ flexDirection: "row", alignItems: "center", gap: s.space3, minHeight: 44 }}>
      <View style={{ width: s.space5, height: s.space5, borderRadius: s.space1, alignItems: "center", justifyContent: "center", borderWidth: checked ? 0 : 2, borderColor: c.textMuted, backgroundColor: checked ? c.accent : c.bg }}>
        {checked && <IconCheck color={c.onAccent} />}
      </View>
      <Text style={{ flex: 1, fontFamily: font.ui, fontSize: s.textMd, color: c.text }}>{label}</Text>
    </Pressable>
  );
}

/** The tags of a card as text, spaces between them, as in Anki (app/src/shell/tags-field.tsx). */
export function TagsField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <Field label="Tags" value={value} onChangeText={onChange} placeholder="Spaces between tags" autoCapitalize="none" autoCorrect={false} spellCheck={false} />;
}

/** A switch with its words (components/Switch.tsx). The whole row is the switch. */
export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  const { c, s } = useTheme();
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={label} onPress={() => onChange(!value)} style={{ flexDirection: "row", alignItems: "center", gap: s.space3, minHeight: 48 }}>
      <View style={{ width: s.space12, height: s.space8, borderRadius: s.radiusPill, padding: value ? s.space1 : s.space1 - 2, borderWidth: value ? 0 : 2, borderColor: c.text, alignItems: value ? "flex-end" : "flex-start", backgroundColor: value ? c.accent : "transparent" }}>
        <View style={{ width: s.space6, height: s.space6, borderRadius: s.space3, backgroundColor: value ? c.onAccent : c.text }} />
      </View>
      <Text style={{ flex: 1, fontFamily: font.display, fontSize: s.textMd, color: c.text }}>{label}</Text>
    </Pressable>
  );
}
