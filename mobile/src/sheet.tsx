import { NavigationBar } from "expo-navigation-bar";
import { useEffect, useState, type ReactNode } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { font, useTheme } from "./theme";
import { ToastHere } from "./toast";

/** A dialog on a phone: a sheet from the bottom (app/src/shell/Sheet.tsx). A touch outside or Back closes it. */
export function Sheet({ open, title, onClose, onShow, footer, children }: { open: boolean; title: string; onClose: () => void; /** The sheet is on screen: the time to focus a field. A moment later: Android shows no keyboard for a window that is still opening. */ onShow?: () => void; /** Buttons that stay in view under the part that scrolls. */ footer?: ReactNode; children: ReactNode }) {
  const { c, s, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  // Over the keyboard the sheet needs no room for the system's bar.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const subs = [Keyboard.addListener("keyboardDidShow", () => setTyping(true)), Keyboard.addListener("keyboardDidHide", () => setTyping(false))];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  const bottom = typing ? 0 : insets.bottom;
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} onShow={onShow && (() => void setTimeout(onShow, 100))} statusBarTranslucent navigationBarTranslucent>
      {/* The sheet's own ground is at the bottom now. */}
      {open && <NavigationBar style={isDark ? "light" : "dark"} />}
      {/* The sheet stands on the keyboard, so the keyboard covers no field and no button. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]} />
        <View accessibilityViewIsModal style={{ maxHeight: "92%", backgroundColor: c.surface, borderTopLeftRadius: s.radiusXl, borderTopRightRadius: s.radiusXl, borderTopWidth: isDark ? 1 : 0, borderColor: c.line }}>
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }} contentContainerStyle={{ paddingTop: s.space3, paddingHorizontal: s.space4, paddingBottom: footer ? s.space3 : s.space6 + bottom, gap: s.space3 }}>
            <View style={{ alignSelf: "center", width: s.space12, height: 5, borderRadius: s.radiusPill, backgroundColor: c.textMuted, opacity: 0.55, marginBottom: s.space2 }} />
            <Text accessibilityRole="header" style={{ fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text }}>{title}</Text>
            {children}
          </ScrollView>
          {/* A line over the buttons, not a fade: a fade would lie over the field that Android scrolls to the foot. */}
          {footer && (
            <View style={{ paddingTop: s.space1, paddingHorizontal: s.space4, paddingBottom: s.space4 + bottom, gap: s.space1, borderTopWidth: 1, borderColor: c.line }}>
              {footer}
            </View>
          )}
        </View>
        <ToastHere />
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * True on a small screen or with large text. There a footer must hold one row only, or it eats the field: the web's
 * line is 640 px of height too.
 */
export function useCramped() {
  const { height, fontScale } = useWindowDimensions();
  return height / fontScale < 640;
}

/** The grey body text of a sheet. */
export function SheetText({ children }: { children: ReactNode }) {
  const { c, s } = useTheme();
  return <Text style={{ fontFamily: font.ui, fontSize: s.textMd, lineHeight: 25, color: c.textMuted }}>{children}</Text>;
}
