import { useFocusEffect } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { AIMS, DAY_START_HOURS, type Settings } from "../../../app/src/engine";
import { failedLine } from "../../../app/src/shell/failed";
import { AIM_NOTE, hourName, THEMES } from "../../../app/src/shell/settings-words";
import { AboutSheet } from "../../src/about-sheet";
import { BackupSheet } from "../../src/backup-sheet";
import { BandTitle } from "../../src/band-text";
import { useEngine } from "../../src/engine-context";
import { Field } from "../../src/field";
import { Band } from "../../src/scene";
import { Sheet } from "../../src/sheet";
import { TOPBAR_H } from "../../src/shell";
import { font, useTheme } from "../../src/theme";
import { useThemePref } from "../../src/theme-pref";
import { useToast } from "../../src/toast";
import { Chip, Pill } from "../../src/ui";

// The web's Settings page at phone width (app/src/shell/settings.tsx). No Keyboard shortcuts: there are no keys.

function Panel({ title, children }: { title: string; children: ReactNode }) {
  const { c, s } = useTheme();
  return (
    <View style={{ gap: s.space3, padding: s.space4, backgroundColor: c.bgSunk, borderRadius: s.radiusMd }}>
      <Text accessibilityRole="header" style={{ fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text }}>{title}</Text>
      {children}
    </View>
  );
}

function Choices({ label, children }: { label: string; children: ReactNode }) {
  const { s } = useTheme();
  return <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: s.space2 }}>{children}</View>;
}

/** The choices that hold for every deck. Each one is saved as soon as it is picked. */
function Study({ saved, save }: { saved: Settings; save: (change: Partial<Settings>) => void }) {
  const { c, s } = useTheme();
  const [picking, setPicking] = useState(false);
  // What is typed, while you type. Empty is not saved.
  const [typed, setTyped] = useState<string | null>(null);
  const label = { fontFamily: font.display, fontSize: s.textSm, color: c.text } as const;
  return (
    <>
      <Panel title="Study">
        <Text style={label}>How well to remember</Text>
        <Choices label="How well to remember">
          {AIMS.map((aim) => <Chip key={aim} raised role="radio" label={`${aim}%`} on={saved.aim === aim} onPress={() => save({ aim })} />)}
        </Choices>
        <Text style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMuted }}>{AIM_NOTE}</Text>
        <Text style={[label, { marginTop: s.space2 }]}>Day starts at</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Day starts at, ${hourName(saved.dayStartsAt)}`} onPress={() => setPicking(true)} style={{ alignSelf: "flex-start", minWidth: 192, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: s.space3, minHeight: s.controlH, paddingHorizontal: s.space4, borderRadius: s.radiusMd, backgroundColor: c.surface }}>
          <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.text }}>{hourName(saved.dayStartsAt)}</Text>
          <Svg width={16} height={16} viewBox="0 0 16 16"><Path d="M4 6l4 4 4-4" stroke={c.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
        </Pressable>
      </Panel>
      <Panel title="New decks">
        <Field
          label="New cards a day"
          value={typed ?? String(saved.newPerDay)}
          onChangeText={(text) => {
            const digits = text.replace(/\D/g, "");
            setTyped(digits);
            if (digits !== "") save({ newPerDay: Number(digits) });
          }}
          onBlur={() => setTyped(null)}
          keyboardType="number-pad"
          maxLength={5}
          selectTextOnFocus
          style={{ width: 120, backgroundColor: c.surface }}
        />
        <Pressable accessibilityRole="switch" accessibilityState={{ checked: saved.speakAuto }} accessibilityLabel="Play sound automatically" onPress={() => save({ speakAuto: !saved.speakAuto })} style={{ flexDirection: "row", alignItems: "center", gap: s.space3, minHeight: s.controlH }}>
          <Text style={{ flex: 1, fontFamily: font.ui, fontSize: s.textMd, color: c.text }}>Play sound automatically</Text>
          {/* The row is the control. The switch shows it. */}
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
            <Switch value={saved.speakAuto} trackColor={{ false: c.textMuted, true: c.accent }} thumbColor={c.surface} />
          </View>
        </Pressable>
      </Panel>
      {picking && (
        <Sheet open title="Day starts at" onClose={() => setPicking(false)}>
          <View accessibilityRole="radiogroup">
            {DAY_START_HOURS.map((hour) => (
              <Pressable key={hour} accessibilityRole="radio" accessibilityState={{ checked: hour === saved.dayStartsAt }} onPress={() => { setPicking(false); save({ dayStartsAt: hour }); }} style={({ pressed }) => ({ minHeight: 52, justifyContent: "center", paddingHorizontal: s.space3, borderRadius: s.radiusSm, backgroundColor: pressed || hour === saved.dayStartsAt ? c.bgSunk : "transparent" })}>
                <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.text }}>{hourName(hour)}</Text>
              </Pressable>
            ))}
          </View>
        </Sheet>
      )}
    </>
  );
}

export default function SettingsScreen() {
  const { c, s } = useTheme();
  const insets = useSafeAreaInsets();
  const { engine, status, change } = useEngine();
  const toast = useToast();
  const [theme, setTheme] = useThemePref();
  const [saved, setSaved] = useState<Settings | null>(null);
  const [sheet, setSheet] = useState<"backup" | "about" | null>(null);

  const read = useCallback(() => {
    engine?.getSettings().then(setSaved, (e) => console.error(e));
  }, [engine]);
  // Read again when the screen comes back, and after the Backup sheet: a restore brings other choices.
  useFocusEffect(read);
  const close = () => {
    setSheet(null);
    read();
  };

  const save = (next: Partial<Settings>) => {
    // Shown at once, so the control does not jump back while the write runs.
    setSaved((now) => now && { ...now, ...next });
    change((e) => e.setSettings(next)).catch((e) => {
      console.error(e);
      toast(failedLine(e, "banki couldn't save that."));
      // A write that failed shows what is saved again.
      read();
    });
  };

  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={insets.top + TOPBAR_H} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingBottom: s.space8 }} keyboardShouldPersistTaps="handled">
        <Band cover="mist">
          <BandTitle>Settings</BandTitle>
        </Band>
        <View style={{ padding: s.space4, paddingTop: s.space6, gap: s.space4, backgroundColor: c.bg }}>
          <Panel title="Theme">
            <Choices label="Theme">
              {THEMES.map(([pref, name]) => <Chip key={pref} raised role="radio" label={name} on={theme === pref} onPress={() => setTheme(pref)} />)}
            </Choices>
          </Panel>
          {/* With no store (the decks did not open) the theme and the buttons still work. Decks says why. */}
          {status === "ready" && saved && <Study saved={saved} save={save} />}
          <View style={{ gap: s.space3 }}>
            <Pill primary={false} label="Backup" onPress={() => setSheet("backup")} />
            <Pill primary={false} label="About banki" onPress={() => setSheet("about")} />
          </View>
        </View>
      </ScrollView>
      <BackupSheet open={sheet === "backup"} onClose={close} />
      <AboutSheet open={sheet === "about"} onClose={close} />
    </KeyboardAvoidingView>
  );
}
