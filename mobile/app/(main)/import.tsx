import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, ScrollView, Text, View } from "react-native";
import Svg, { G, Path, Rect } from "react-native-svg";
import { pathLabel } from "../../../app/src/shell/format";
import { EXPORT_HELP_TEXT, importFailure, importingFill, importingLine, SHARED_DECKS_URL } from "../../../app/src/shell/import-text";
import { BandTitle } from "../../src/band-text";
import { useEngine } from "../../src/engine-context";
import { useImport, type ImportPhase } from "../../src/import-context";
import { Band } from "../../src/scene";
import { Sheet, SheetText } from "../../src/sheet";
import { font, useTheme } from "../../src/theme";
import { ButtonRow, Link, Pill } from "../../src/ui";

/** The small drawn box and the card that drops into it. */
function BoxArt() {
  const { c } = useTheme();
  return (
    <Svg width={78} height={68} viewBox="0 0 160 140">
      <G transform="rotate(-8 80 26)">
        <Rect x="52" y="6" width="56" height="40" rx="8" fill={c.surface} stroke={c.text} strokeWidth="4" />
        <Path d="M66 24h28M68 34h18" stroke={c.textMuted} strokeWidth="4" strokeLinecap="round" />
      </G>
      <Path d="M30 62h100l-8 66H38z" fill={c.nCabin} />
      <Path d="M24 62h112" stroke={c.text} strokeWidth="10" strokeLinecap="round" />
      <Rect x="62" y="84" width="36" height="12" rx="6" fill={c.nWin} />
    </Svg>
  );
}

function Ready({ failed }: { failed: Extract<ImportPhase, { name: "failed" }> | null }) {
  const { c, s } = useTheme();
  const { choose } = useImport();
  const { engine } = useEngine();
  const [help, setHelp] = useState(false);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const error = failed && importFailure(failed.error, failed.message, "Close banki and open it again.");
  return (
    <>
      <View
        onLayout={(e) => setBox(e.nativeEvent.layout)}
        style={{ alignItems: "center", gap: s.space3, paddingVertical: s.space5, paddingHorizontal: s.space6, borderRadius: s.radiusXl, backgroundColor: error ? c.dangerSunk : c.bgSunk }}
      >
        {box.width > 0 && (
          <Svg style={{ position: "absolute", left: 0, top: 0 }} width={box.width} height={box.height}>
            <Rect x="3" y="3" width={box.width - 6} height={box.height - 6} rx={s.radiusLg} fill="none" stroke={c.textMuted} strokeWidth="3" strokeDasharray="2 13" strokeLinecap="round" />
          </Svg>
        )}
        <BoxArt />
        <Text accessibilityRole={error ? "alert" : undefined} style={{ fontFamily: font.displayBlack, fontSize: s.textXl, textAlign: "center", color: error ? c.dangerText : c.text }}>{error ? error.title : "Add an Anki deck"}</Text>
        {error && <Text style={{ fontFamily: font.ui, fontSize: s.textMd, textAlign: "center", color: c.textMuted }}>{error.line}</Text>}
        <Pill label={error ? "Try another file" : "Choose a file"} disabled={!engine} onPress={() => void choose()} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: s.space6 }}>
        <Link label="How do I export from Anki?" onPress={() => setHelp((h) => !h)} />
        <Link label="Find shared decks" onPress={() => void Linking.openURL(SHARED_DECKS_URL)} />
      </View>
      {help && <Text style={{ fontFamily: font.ui, fontSize: s.textSm, lineHeight: 22, textAlign: "center", color: c.textMuted }}>{EXPORT_HELP_TEXT}</Text>}
    </>
  );
}

function Working({ phase }: { phase: Extract<ImportPhase, { name: "working" }> }) {
  const { c, s } = useTheme();
  const { cancel } = useImport();
  const saving = phase.progress?.step === "writing";
  return (
    <View style={{ alignItems: "center", gap: s.space6, padding: s.space6, borderRadius: s.radiusXl, backgroundColor: c.bgSunk }}>
      <Text accessibilityLiveRegion="polite" style={{ fontFamily: font.display, fontSize: s.textLg, lineHeight: 26, textAlign: "center", color: c.text }}>{importingLine(phase.file, phase.progress)}</Text>
      <View accessibilityRole="progressbar" accessibilityLabel="Import progress" style={{ alignSelf: "stretch", height: s.space2, borderRadius: s.radiusPill, overflow: "hidden", backgroundColor: c.bg }}>
        <View style={{ width: `${importingFill(phase.progress) * 100}%`, height: "100%", borderRadius: s.radiusPill, backgroundColor: c.progress }} />
      </View>
      {/* After the write starts, nothing can stop it. */}
      <Pill primary={false} label={saving ? "Saving…" : "Cancel"} disabled={saving} onPress={cancel} />
    </View>
  );
}

export default function Import() {
  const { s } = useTheme();
  const { phase, answer, reset } = useImport();
  // An error belongs to one visit: coming back to the screen shows a fresh box.
  useFocusEffect(useCallback(() => reset, [reset]));
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: s.space8 }}>
      <Band cover="mist"><BandTitle>Import from Anki</BandTitle></Band>
      <View style={{ paddingTop: s.space6, paddingHorizontal: s.space4, gap: s.space3 }}>
        {/* While the question is open, nothing else shows behind it. */}
        {phase.name === "working" ? <Working phase={phase} /> : phase.name === "here" ? null : <Ready failed={phase.name === "failed" ? phase : null} />}
      </View>
      <Sheet open={phase.name === "here"} title={phase.name === "here" ? `${pathLabel(phase.deck)} is already here.` : ""} onClose={reset}>
        <SheetText>
          <Text style={{ fontFamily: font.uiBold }}>Update it</Text> keeps your progress. <Text style={{ fontFamily: font.uiBold }}>Keep both</Text> adds a copy.
        </SheetText>
        <ButtonRow>
          <Pill primary={false} label="Keep both" onPress={() => answer("keepBoth")} style={{ flex: 1 }} />
          <Pill label="Update it" onPress={() => answer("update")} style={{ flex: 1 }} />
        </ButtonRow>
      </Sheet>
    </ScrollView>
  );
}
