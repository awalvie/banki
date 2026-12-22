import { useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { Pressable, Text, TextInput, View, type TextInputProps } from "react-native";
import { IconCheck } from "./icons";
import { font, useTheme } from "./theme";

/** What a ref to a text box holds. */
export type Input = ComponentRef<typeof TextInput>;

/** A labelled text box of a sheet (.bk-field). */
export function Field({ ref, label, error, note, style, multiline, corner, onFocus, onBlur, ...props }: TextInputProps & { ref?: Ref<Input>; label: string; error?: string; note?: string; /** Buttons in the corner of the box, 88 wide. */ corner?: ReactNode }) {
  const { c, s, isDark } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: s.space2 }}>
      <Text style={{ fontFamily: font.display, fontSize: s.textSm, color: c.text }}>{label}</Text>
      <View>
      <TextInput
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
export function TextAction({ label, onPress, danger = false, disabled = false }: { label: string; onPress: () => void; danger?: boolean; disabled?: boolean }) {
  const { c, s } = useTheme();
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => ({ minHeight: 44, minWidth: 44, justifyContent: "center", opacity: disabled ? 0.45 : pressed ? 0.7 : 1 })}>
      <Text style={{ fontFamily: font.uiBold, fontSize: s.textMd, color: danger ? c.dangerText : c.text }}>{label}</Text>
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
