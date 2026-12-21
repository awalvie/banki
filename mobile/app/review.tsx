import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import CardFace from "../src/card-face";
import { flatDecks, RATINGS, type Card, type DeckNode, type Rating, type Run } from "../../app/src/engine";
import { doneLine, formatInterval, RATING_LABEL } from "../../app/src/shell/format";
import { Scene } from "../src/scene";
import { useEngine } from "../src/engine-context";
import { font, useTheme } from "../src/theme";
import { Pill } from "../src/ui";

const MORE = 10;

export default function Review() {
  const { c, s, isDark } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { engine, decks, refresh } = useEngine();
  const { deck: deckParam } = useLocalSearchParams<{ deck: string }>();
  const deckId = Number(deckParam);
  const deck = flatDecks(decks).find((d) => d.id === deckId);
  const [run, setRun] = useState<Run | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [, bump] = useState(0);

  const begin = useCallback(async (more?: number) => {
    if (!engine) return;
    const r = more ? await engine.studyMore(deckId, more) : await engine.startRun(deckId);
    setRun(r);
    setCard(r.current());
    setFlipped(false);
  }, [engine, deckId]);
  useEffect(() => void begin(), [begin]);

  const leave = async () => {
    await refresh();
    router.back();
  };
  const rate = async (r: Rating) => {
    if (!run) return;
    await run.rate(r);
    setCard(run.current());
    setFlipped(false);
    bump((n) => n + 1);
  };
  const undo = async () => {
    if (!run) return;
    await run.undo();
    setCard(run.current());
    setFlipped(false);
    bump((n) => n + 1);
  };

  if (!run || !deck) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  const left = run.cardsLeft();
  const { answers, cards, ms } = run.summary();
  const total = answers + left;

  if (!card) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Scene cover={deck.cover} height={insets.top + 200} sunDown />
        <View style={{ flex: 1, padding: s.space6, gap: s.space3, justifyContent: "center" }}>
          <Text style={{ fontFamily: font.displayBlack, fontSize: s.text2xl, color: c.text }}>Done for today.</Text>
          {cards > 0 && <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.textMuted }}>{doneLine(cards, ms)}</Text>}
        </View>
        <View style={{ padding: s.space4, paddingBottom: Math.max(insets.bottom, s.space4) + s.space2, gap: s.space3 }}>
          <Pill label="Back to decks" onPress={leave} />
          {deck.newAvailable > 0 && <Pill primary={false} label={`Study ${MORE} more`} onPress={() => void begin(MORE)} />}
        </View>
      </View>
    );
  }

  const intervals = run.intervals();
  const word = card.front.length > 40 ? 28 : card.front.length > 14 ? 40 : 56;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Scene cover={deck.cover} height={insets.top + 90} progress={total === 0 ? 0 : answers / total} />
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: s.space4, paddingVertical: s.space3 }}>
        <Pressable accessibilityLabel="Exit" onPress={leave} hitSlop={12} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <Svg width={24} height={24} viewBox="0 0 24 24"><Path d="M6 6l12 12M18 6L6 18" stroke={c.text} strokeWidth={2.2} strokeLinecap="round" /></Svg>
        </Pressable>
        <Text style={{ fontFamily: font.uiBold, fontSize: s.textSm, color: c.textMutedStrong }}>{left} left</Text>
        <Pressable accessibilityLabel="Undo" disabled={!run.canUndo()} onPress={undo} hitSlop={12} style={{ height: 44, paddingHorizontal: s.space3, flexDirection: "row", gap: 6, alignItems: "center", opacity: run.canUndo() ? 1 : 0.4 }}>
          <Svg width={20} height={20} viewBox="0 0 24 24"><Path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" fill="none" stroke={c.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></Svg>
          <Text style={{ fontFamily: font.uiBold, fontSize: s.textSm, color: c.text }}>Undo</Text>
        </Pressable>
      </View>
      <Pressable onPress={() => setFlipped(true)} style={{ flex: 1, marginHorizontal: s.space4, backgroundColor: c.surface, borderRadius: s.radiusLg, overflow: "hidden", borderWidth: isDark ? 1 : 0, borderColor: c.line }}>
        <View pointerEvents="none" style={{ flex: 1 }}>
        <CardFace dom={{ scrollEnabled: false }} front={card.front} back={flipped ? card.back : null} text={c.text} muted={c.textMuted} accent={c.accent} display="Gabarito" ui="Onest" word={word} />
        </View>
      </Pressable>
      <View style={{ padding: s.space4, paddingBottom: Math.max(insets.bottom, s.space4) + s.space2 }}>
        {flipped && intervals ? (
          <View style={{ flexDirection: "row", gap: s.space3 }}>
            {RATINGS.map((r) => {
              const good = r === "good";
              return (
                <Pressable key={r} onPress={() => void rate(r)} style={({ pressed }) => ({ flex: 1, height: s.rateH, borderRadius: s.radiusMd, alignItems: "center", justifyContent: "center", gap: 2, backgroundColor: good ? c.accent : c.control, borderWidth: !good && isDark ? 1.5 : 0, borderColor: c.line, opacity: pressed ? 0.85 : 1 })}>
                  <Text style={{ fontFamily: font.display, fontSize: s.textLg, color: good ? c.onAccent : c.text }}>{RATING_LABEL[r]}</Text>
                  <Text style={{ fontFamily: font.uiBold, fontSize: s.textXs, color: good ? c.onAccent : c.textMutedStrong }}>{formatInterval(intervals[r])}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <Pressable onPress={() => setFlipped(true)} style={{ height: s.rateH, borderRadius: s.radiusMd, backgroundColor: c.accent, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontFamily: font.display, fontSize: s.textLg, color: c.onAccent }}>Show answer</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
