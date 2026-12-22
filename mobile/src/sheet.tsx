import { NavigationBar } from "expo-navigation-bar";
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { font, useTheme } from "./theme";

/** A dialog on a phone: a sheet from the bottom (app/src/shell/Sheet.tsx). A touch outside or Back closes it. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const { c, s, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {/* The sheet's own ground is at the bottom now. */}
      {open && <NavigationBar style={isDark ? "light" : "dark"} />}
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]} />
        <View accessibilityViewIsModal style={{ maxHeight: "92%", backgroundColor: c.surface, borderTopLeftRadius: s.radiusXl, borderTopRightRadius: s.radiusXl, borderTopWidth: isDark ? 1 : 0, borderColor: c.line }}>
          <ScrollView bounces={false} contentContainerStyle={{ paddingTop: s.space3, paddingHorizontal: s.space4, paddingBottom: s.space6 + insets.bottom, gap: s.space3 }}>
            <View style={{ alignSelf: "center", width: s.space12, height: 5, borderRadius: s.radiusPill, backgroundColor: c.textMuted, opacity: 0.55, marginBottom: s.space2 }} />
            <Text accessibilityRole="header" style={{ fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text }}>{title}</Text>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** The grey body text of a sheet. */
export function SheetText({ children }: { children: ReactNode }) {
  const { c, s } = useTheme();
  return <Text style={{ fontFamily: font.ui, fontSize: s.textMd, lineHeight: 25, color: c.textMuted }}>{children}</Text>;
}
