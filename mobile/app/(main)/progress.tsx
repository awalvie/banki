import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { flatDecks, type Progress } from "../../../app/src/engine";
import { formatCount, pathLabel } from "../../../app/src/shell/format";
import { COMING_NOTE, comingBars, comingLine, doneBars, NOTHING_COMING, NOTHING_DONE, recallLine, recallPercent, STAGE_LABEL, stageRows, startedLine, studyTimeLine, todayNumbers, tooFewLine } from "../../../app/src/shell/progress-words";
import { BandTitle } from "../../src/band-text";
import { DeckList, DeckPath } from "../../src/deck-picker";
import { useEngine } from "../../src/engine-context";
import { IconBack } from "../../src/icons";
import { Bars } from "../../src/progress-chart";
import { Band } from "../../src/scene";
import { Sheet } from "../../src/sheet";
import { font, useTheme } from "../../src/theme";
import { Link, Pill } from "../../src/ui";

// The web's Progress page at phone width (app/src/shell/progress.tsx).

const ALL = "All decks";

function Block({ title, children }: { title: string; children: ReactNode }) {
  const { c, s } = useTheme();
  return (
    <View style={{ gap: s.space3, padding: s.space4, backgroundColor: c.bgSunk, borderRadius: s.radiusMd }}>
      <Text accessibilityRole="header" style={{ fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text }}>{title}</Text>
      {children}
    </View>
  );
}

function Line({ children, quiet = false }: { children: ReactNode; quiet?: boolean }) {
  const { c, s } = useTheme();
  return <Text style={{ fontFamily: font.ui, fontSize: quiet ? s.textSm : s.textMd, color: quiet ? c.textMuted : c.text }}>{children}</Text>;
}

function Recall({ recall }: { recall: Progress["recall"] }) {
  const { c, s } = useTheme();
  const percent = recallPercent(recall);
  return (
    <Block title="How well you remember">
      {percent === null ? (
        <Line>{tooFewLine(recall.reviews)}</Line>
      ) : (
        <>
          <Text style={{ fontFamily: font.displayBlack, fontSize: s.text3xl, color: c.text }}>{percent}%</Text>
          <Line>{recallLine(recall.reviews)}</Line>
        </>
      )}
    </Block>
  );
}

function Today({ progress }: { progress: Progress }) {
  const { c, s } = useTheme();
  return (
    <Block title="Today">
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s.space4 }}>
        {todayNumbers(progress).map(({ value, label }) => (
          <View key={label} accessible accessibilityLabel={`${value} ${label}`} style={{ flexGrow: 1 }}>
            <Text style={{ fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text }}>{value}</Text>
            <Line quiet>{label}</Line>
          </View>
        ))}
      </View>
    </Block>
  );
}

function Coming({ coming }: { coming: Progress["coming"] }) {
  const total = coming.reduce((sum, d) => sum + d.cards, 0);
  return (
    <Block title="Coming">
      {total === 0 ? <Line>{NOTHING_COMING}</Line> : (
        <>
          <Line>{comingLine(total)}</Line>
          <Bars label="Cards due, by day" {...comingBars(coming)} />
          <Line quiet>{COMING_NOTE}</Line>
        </>
      )}
    </Block>
  );
}

function Stages({ stages }: { stages: Progress["stages"] }) {
  const { c, s } = useTheme();
  const number = { fontFamily: font.display, fontSize: s.textMd, color: c.text } as const;
  return (
    <Block title="Where your cards are">
      <Line>{startedLine(stages)}</Line>
      {stageRows(stages).map(({ key, cards, share }) => (
        <View key={key} accessible accessibilityLabel={`${STAGE_LABEL[key]}, ${formatCount(cards)}`} style={{ gap: s.space1 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: s.space4 }}>
            <Text style={{ flexShrink: 1, fontFamily: font.ui, fontSize: s.textMd, color: c.text }}>{STAGE_LABEL[key]}</Text>
            <Text style={number}>{formatCount(cards)}</Text>
          </View>
          <View style={{ height: s.space2, borderRadius: s.radiusPill, backgroundColor: c.bg }}>
            {cards > 0 && <View style={{ height: "100%", minWidth: s.space2, width: `${share * 100}%`, borderRadius: s.radiusPill, backgroundColor: c.accent }} />}
          </View>
        </View>
      ))}
    </Block>
  );
}

function Done({ done }: { done: Progress["done"] }) {
  const ms = done.reduce((sum, d) => sum + d.ms, 0);
  return (
    <Block title="What you did">
      {!done.some((d) => d.cards > 0) ? <Line>{NOTHING_DONE}</Line> : (
        <>
          <Line>{studyTimeLine(ms)}</Line>
          <Bars label="Cards done, by day" {...doneBars(done)} />
        </>
      )}
    </Block>
  );
}

export default function ProgressScreen() {
  const { c, s } = useTheme();
  const router = useRouter();
  const { engine, status, decks } = useEngine();
  const { deck: param } = useLocalSearchParams<{ deck?: string }>();
  const id = param ? Number(param) : undefined;
  const flat = flatDecks(decks);
  const deck = id === undefined ? undefined : flat.find((d) => d.id === id);
  const gone = id !== undefined && !deck;
  // With the deck it is for, so the numbers of one deck are never shown as another's.
  const [shown, setShown] = useState<{ id?: number; progress: Progress } | null>(null);
  const [picking, setPicking] = useState(false);
  // A review, a write and a new day change the numbers.
  const [version, setVersion] = useState(0);
  useFocusEffect(useCallback(() => setVersion((v) => v + 1), []));
  useEffect(() => engine?.onContentChange(() => setVersion((v) => v + 1)), [engine]);

  useEffect(() => {
    if (!engine || gone) return;
    let live = true;
    engine.progress(id).then((progress) => live && setShown({ id, progress }), (e) => console.error(e));
    return () => void (live = false);
  }, [engine, id, gone, version]);

  // Decks says why they could not be opened.
  useEffect(() => {
    if (status === "error") router.dismissTo("/");
  }, [status, router]);
  if (status !== "ready") return null;

  if (gone) {
    return (
      <View style={{ padding: s.space4, paddingTop: s.space6, alignItems: "flex-start", gap: s.space3 }}>
        <Text style={{ fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text }}>That deck isn't here.</Text>
        <Link label="Back to decks" onPress={() => router.dismissTo("/")} />
      </View>
    );
  }

  const cards = deck ? deck.cards : decks.reduce((sum, d) => sum + d.cards, 0);
  const progress = shown && shown.id === id ? shown.progress : null;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: s.space8 }}>
      <Band cover={deck?.cover ?? "mist"}>
        {deck && (
          <Pressable accessibilityRole="link" accessibilityLabel={`Back to ${deck.name}`} onPress={() => router.dismissTo({ pathname: "/deck/[id]", params: { id: String(deck.id) } })} style={{ flexDirection: "row", alignItems: "center", gap: s.space1, minHeight: 44, alignSelf: "flex-start", maxWidth: "100%" }}>
            <IconBack color={c.text} />
            <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.uiBold, fontSize: s.textSm, color: c.text }}>{deck.name}</Text>
          </Pressable>
        )}
        <BandTitle>Progress</BandTitle>
        {flat.length > 0 && (
          <Pressable accessibilityRole="button" accessibilityLabel={`Deck: ${deck ? pathLabel(deck.path) : ALL}`} onPress={() => setPicking(true)} style={{ marginTop: s.space3, alignSelf: "flex-start", maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: s.space3, minHeight: s.controlH, paddingHorizontal: s.space4, borderRadius: s.radiusMd, backgroundColor: c.surface }}>
            {deck ? (
              <>
                <Text style={{ fontSize: s.textMd }}>{deck.emoji}</Text>
                <DeckPath path={deck.path} />
              </>
            ) : (
              <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.text }}>{ALL}</Text>
            )}
            <Svg width={16} height={16} viewBox="0 0 16 16"><Path d="M4 6l4 4 4-4" stroke={c.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
          </Pressable>
        )}
      </Band>
      <View style={{ padding: s.space4, paddingTop: s.space6, gap: s.space4 }}>
        {cards === 0 ? (
          <>
            <Text style={{ fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text }}>No cards yet.</Text>
            {flat.length === 0 && <Pill label="Import from Anki" onPress={() => router.push("/import")} />}
          </>
        ) : progress && (
          // A new deck starts its charts at their own first bar.
          <View key={id ?? "all"} style={{ gap: s.space4 }}>
            <Today progress={progress} />
            <Done done={progress.done} />
            <Coming coming={progress.coming} />
            <Stages stages={progress.stages} />
            <Recall recall={progress.recall} />
          </View>
        )}
      </View>
      {picking && (
        <Sheet open title="Deck" onClose={() => setPicking(false)}>
          <DeckList decks={flat} top={ALL} chosen={id} onPick={(to) => { setPicking(false); router.setParams({ deck: to ? String(to.id) : "" }); }} />
        </Sheet>
      )}
    </ScrollView>
  );
}
