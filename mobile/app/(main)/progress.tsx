import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { flatDecks, type Progress } from "../../../app/src/engine";
import { formatCount, pathLabel } from "../../../app/src/shell/format";
import { comingBars, doneBars, NOTHING_COMING, NOTHING_DONE, recallLine, recallPercent, STAGE_LABEL, stageParts, todayNumbers } from "../../../app/src/shell/progress-words";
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

/** A mix of two `#rrggbb` colours, as `color-mix` on the web. */
const mix = (a: string, b: string, part: number) =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * part + parseInt(b.slice(i, i + 2), 16) * (1 - part)).toString(16).padStart(2, "0")).join("")}`;

/** The better known, the stronger the colour. New and paused cards are not in the bar, so they have none. */
function useStageColors(): Partial<Record<keyof Progress["stages"], string>> {
  const { c } = useTheme();
  return { learning: mix(c.accent, c.bgSunk, 0.35), short: mix(c.accent, c.bgSunk, 0.65), long: c.accent };
}

function PartsBar({ parts }: { parts: { key: string; share: number; color: string | undefined }[] }) {
  const { c, s } = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 2, height: s.space4, borderRadius: s.radiusPill, overflow: "hidden", backgroundColor: c.bg }}>
      {parts.map(({ key, share, color }) => <View key={key} style={{ width: `${share * 100}%`, minWidth: s.space2, flexShrink: 1, backgroundColor: color }} />)}
    </View>
  );
}

function Recall({ percent, reviews }: { percent: number; reviews: number }) {
  const { c, s } = useTheme();
  return (
    <Block title="How well you remember">
      <Text style={{ fontFamily: font.displayBlack, fontSize: s.text3xl, color: c.text }}>
        {percent}% <Text style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMuted }}>{recallLine(reviews)}</Text>
      </Text>
      <PartsBar parts={[{ key: "known", share: percent / 100, color: c.accent }]} />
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
  return (
    <Block title="Coming">
      {coming.some((d) => d.cards > 0) ? <Bars label="Cards due, by day" {...comingBars(coming)} /> : <Line>{NOTHING_COMING}</Line>}
    </Block>
  );
}

function Stages({ stages }: { stages: Progress["stages"] }) {
  const { c, s } = useTheme();
  const colors = useStageColors();
  const { bar, numbers } = stageParts(stages);
  return (
    <Block title="Where your cards are">
      <PartsBar parts={bar.map((part) => ({ ...part, color: colors[part.key] }))} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: s.space3, columnGap: s.space4 }}>
        {numbers.map(({ key, cards }) => (
          <View key={key} accessible accessibilityLabel={`${STAGE_LABEL[key]}, ${formatCount(cards)}`}>
            <Text style={{ fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text }}>{formatCount(cards)}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: s.space2 }}>
              {colors[key] && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors[key] }} />}
              <Line quiet>{STAGE_LABEL[key]}</Line>
            </View>
          </View>
        ))}
      </View>
    </Block>
  );
}

function Done({ done }: { done: Progress["done"] }) {
  return (
    <Block title="What you did">
      {done.some((d) => d.cards > 0) ? <Bars label="Cards done, by day" {...doneBars(done)} /> : <Line>{NOTHING_DONE}</Line>}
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
  const percent = progress && recallPercent(progress.recall);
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
            {/* With too few reviews a percentage says nothing, so it is not there. */}
            {percent !== null && <Recall percent={percent} reviews={progress.recall.reviews} />}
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
