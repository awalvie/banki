import { Redirect, useRouter } from "expo-router";
import { Linking, ScrollView, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { cardCount, formatCount } from "../../../app/src/shell/format";
import { EXPORT_HELP_URL, importSummary } from "../../../app/src/shell/import-text";
import { useImport } from "../../src/import-context";
import { Scene } from "../../src/scene";
import { font, useTheme } from "../../src/theme";
import { Link, Pill } from "../../src/ui";
import { UndoImport } from "../../src/undo-import";

/** What the import brought in: a calm arrival on the deck's scene. */
export default function Imported() {
  const { c, s } = useTheme();
  const router = useRouter();
  const { result } = useImport();
  if (!result) return <Redirect href="/" />;
  const { first, study, only, title, deckLines, progressKept, hiddenLine, notes: allNotes } = importSummary(result);
  // As on the web: with nothing to study, the note about hidden cards is the main line.
  const none = hiddenLine !== null && !study;
  const notes = none ? allNotes.filter((n) => n !== hiddenLine) : allNotes;
  const shown = study ?? first;
  const { update } = result;
  const line = { fontFamily: font.ui, fontSize: s.textMd, textAlign: "center", color: c.text } as const;

  const studyNow = (id: number) => {
    router.dismissTo("/");
    router.push({ pathname: "/review", params: { deck: String(id) } });
  };

  return (
    <ScrollView style={{ backgroundColor: c.bgSunk }} contentContainerStyle={{ flexGrow: 1 }}>
      <Scene cover={shown?.cover ?? "sun"} height={164} progress={0.5} fill />
      <View style={{ padding: s.space4, paddingTop: s.space6, gap: s.space2, alignItems: "center" }}>
        {shown && <Text style={{ fontSize: s.text3xl }}>{shown.emoji}</Text>}
        <Text accessibilityRole="header" style={{ fontFamily: font.displayBlack, fontSize: s.textXl, textAlign: "center", color: c.text }}>{title}</Text>
        {!only && deckLines.map((d) => <Text key={d.id} style={[line, { color: c.textMutedStrong }]}>{d.text}</Text>)}
        {none ? (
          <Text style={line}>{hiddenLine}</Text>
        ) : update ? (
          <>
            <View style={{ flexDirection: "row", gap: s.space5, marginVertical: s.space2 }}>
              {([["new", update.added], ["changed", update.updated], ["the same", update.kept]] as const).filter(([, n]) => n > 0).map(([label, n]) => (
                <View key={label} style={{ alignItems: "center", gap: s.space1 }}>
                  <Text style={{ fontFamily: font.displayBlack, fontSize: s.text2xl, color: c.text }}>{formatCount(n)}</Text>
                  <Text style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMutedStrong }}>{label}</Text>
                </View>
              ))}
            </View>
            <Text style={line}>Your progress stays.</Text>
          </>
        ) : (
          <>
            {only ? <Text style={line}>{cardCount(only.cards)} · {progressKept ? "progress kept" : "all new"}</Text> : progressKept && <Text style={line}>Progress kept</Text>}
            {!progressKept && <Link label="Keep your progress next time" onPress={() => void Linking.openURL(EXPORT_HELP_URL)} />}
          </>
        )}
        {notes.length > 0 && (
          <View style={{ flexDirection: "row", gap: s.space2, paddingVertical: s.space3, paddingHorizontal: s.space4, marginVertical: s.space2, borderRadius: s.radiusMd, backgroundColor: c.bg }}>
            <Svg width={18} height={18} viewBox="0 0 20 20">
              <Circle cx="10" cy="10" r="8" stroke={c.textMuted} strokeWidth="2" fill="none" />
              <Path d="M10 9v5M10 6.2v.1" stroke={c.textMuted} strokeWidth="2.2" strokeLinecap="round" />
            </Svg>
            <View style={{ flexShrink: 1 }}>
              {notes.map((n) => <Text key={n} style={{ fontFamily: font.ui, fontSize: s.textSm, textAlign: "center", color: c.textMuted }}>{n}</Text>)}
            </View>
          </View>
        )}
        <View style={{ alignSelf: "stretch", gap: s.space3, marginTop: s.space4 }}>
          {study && <Pill label="Study now" onPress={() => studyNow(study.id)} />}
          <Pill primary={!study} label="Back to decks" onPress={() => router.dismissTo("/")} />
        </View>
        {result.made && <UndoImport made={result.made} />}
      </View>
    </ScrollView>
  );
}
