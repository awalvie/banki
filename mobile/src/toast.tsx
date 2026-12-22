import { usePathname } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { font, useTheme } from "./theme";
import { TOPBAR_H } from "./shell";

type Toast = { text: string; action?: { label: string; onPress: () => void }; id: number };
const Context = createContext<(text: string, action?: Toast["action"]) => void>(() => {});
export const useToast = () => useContext(Context);
const Shown = createContext<ReactNode>(null);
/** The toast, for a sheet to draw again: a sheet is a window of its own, over the one here. */
export const ToastHere = () => useContext(Shown);

const SHOW_MS = 4000;

/** One short line at the top, under the top bar, as the web does on a phone. Review has no top bar: there it lies on the scene, clear of the header. A new one takes the place of the last. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { c, s } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<Toast | null>(null);
  const top = insets.top + (usePathname().startsWith("/review") ? 0 : TOPBAR_H) + s.space2;
  const show = useCallback((text: string, action?: Toast["action"]) => setToast({ text, action, id: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.action ? 2 * SHOW_MS : SHOW_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const view = toast && (
        <View pointerEvents="box-none" style={{ position: "absolute", left: s.space4, right: s.space4, top }}>
          <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: s.space3, minHeight: s.controlH + s.space2, backgroundColor: c.text, borderRadius: s.radiusMd, paddingHorizontal: s.space4, paddingVertical: s.space2 }}>
            <Text style={{ flex: 1, fontFamily: font.uiMedium, fontSize: s.textSm, color: c.bg }}>{toast.text}</Text>
            {toast.action && (
              <Pressable
                onPress={() => {
                  setToast(null);
                  toast.action!.onPress();
                }}
                style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: s.space4, borderRadius: s.radiusPill, backgroundColor: c.bg }}
              >
                <Text style={{ fontFamily: font.display, fontSize: s.textSm, color: c.text }}>{toast.action.label}</Text>
              </Pressable>
            )}
          </View>
        </View>
  );

  return (
    <Context.Provider value={show}>
      <Shown.Provider value={view}>
        {children}
        {view}
      </Shown.Provider>
    </Context.Provider>
  );
}
