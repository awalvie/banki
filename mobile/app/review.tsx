import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppState, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { answerToType, canShow, compareAnswer, flatDecks, isVideoName, NO_STUDY_OPTIONS, RATINGS, showsAnswer, type CardFilter, type FlatDeck, type Run } from "../../app/src/engine";
import { formatCount, formatInterval, nextDueLine, RATING_LABEL } from "../../app/src/shell/format";
import { doneView, FAILED, STUDY_MORE } from "../../app/src/shell/review-text";
import { CardEditor } from "../src/card-editor";
import CardFace from "../src/card-face";
import { useStar } from "../src/card-more";
import { dataUrl } from "../src/data-url";
import { useEngine } from "../src/engine-context";
import { reviewSession, type ReviewSession } from "../src/review-session";
import { IconStar } from "../src/icons";
import { Scene } from "../src/scene";
import { font, useTheme } from "../src/theme";
import { useToast } from "../src/toast";
import { Compared, TypeAnswer } from "../src/type-answer";
import { Pill } from "../src/ui";

// The web's Review and Done at phone width (app/src/shell/review.tsx and done.tsx).

const NONE = () => () => {};

/** The largest video that goes to the card face, in bytes. */
const MAX_VIDEO_BYTES = 10 * 1024 * 1024;
/** A file of the type that the card face reads as "too big" (`TOO_BIG` there). */
const TOO_BIG_URL = "data:banki/too-big;base64,";

/** `more`: that many new cards past today's limit. `ahead`: the reviews due tomorrow. */
/** `these`: the cards that the search and the filters of the deck screen show ("Study these"). */
type RunKind = { more?: number; ahead?: boolean; these?: { query: string; filter: CardFilter } };

export default function Review() {
  const router = useRouter();
  const toast = useToast();
  const { engine, decks, change } = useEngine();
  const { deck: deckParam, these: theseParam } = useLocalSearchParams<{ deck: string; these?: string }>();
  // Done can go on with another deck, on this same screen.
  const [deckId, setDeckId] = useState(Number(deckParam));
  const [review, setReview] = useState<{ run: Run; session: ReviewSession } | null>(null);
  const state = useSyncExternalStore(review?.session.subscribe ?? NONE, () => review?.session.state() ?? null);
  const flat = flatDecks(decks);
  const deck = flat.find((d) => d.id === deckId);

  const begin = useCallback(
    async (id: number, { more, ahead, these }: RunKind = {}) => {
      if (!engine) return;
      try {
        const run = await (these ? engine.studyThese(id, these.query, these.filter) : more ? engine.studyMore(id, more) : ahead ? engine.studyAhead(id) : engine.startRun(id));
        setDeckId(id);
        setReview({ run, session: reviewSession(run, { write: change, toast }) });
      } catch (e) {
        console.error(e);
        toast(FAILED.start);
        router.back();
      }
    },
    [engine, change, toast, router],
  );
  useEffect(() => void begin(Number(deckParam), theseParam ? { these: JSON.parse(theseParam) } : undefined), [begin, deckParam, theseParam]);

  // Back in front, maybe on a new study day (it starts at 4 am): the card, its next times and Done are read again.
  const [woken, setWoken] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (now) => {
      if (now !== "active") return;
      void review?.session.refresh();
      setWoken((n) => n + 1);
    });
    return () => sub.remove();
  }, [review]);

  if (!review || !state || !deck) return <Ground />;
  if (!state.card) return <Done key={woken} run={review.run} deck={deck} flat={flat} onBack={() => router.back()} onDecks={() => router.dismissTo("/")} onStudy={(id, kind) => void begin(id, kind)} />;
  return <Card session={review.session} deck={deck} flat={flat} onExit={() => router.back()} />;
}

function Ground({ children }: { children?: ReactNode }) {
  const { c } = useTheme();
  return <View style={{ flex: 1, backgroundColor: c.bgSunk }}>{children}</View>;
}

function Card({ session, deck, flat, onExit }: { session: ReviewSession; deck: FlatDeck; flat: FlatDeck[]; onExit: () => void }) {
  const { c, s, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { engine } = useEngine();
  const { height, fontScale } = useWindowDimensions();
  const { card, flipped, key, left, progress, canUndo, intervals } = useSyncExternalStore(session.subscribe, session.state);
  // A web view that the system closed cannot draw again: a new one takes its place.
  const [face, setFace] = useState(0);
  const replaceFace = () => setFace((n) => n + 1);
  // The id of the card in the editor. It can stay open when its card is paused under it.
  const [editing, setEditing] = useState<number | null>(null);
  // What you type is not stored, and it goes with its card.
  const [typing, setTyping] = useState({ card: "", text: "" });
  const keyboard = useKeyboardOpen();
  const star = useStar(() => session.refresh());
  if (!card) return null;
  const playable = canShow(card);
  // The switches of the card's own deck, which can be a sub-deck of the one in review.
  const options = flat.find((d) => d.id === card.deckId)?.study;
  const autoPlay = options?.speakAuto ?? NO_STUDY_OPTIONS.speakAuto;
  const toType = options ? answerToType(card, options.typeAnswer) : null;
  const typed = typing.card === key ? typing.text : "";
  const result = flipped && toType ? compareAnswer(toType.answer, typed, toType) : null;
  // With the keyboard open there is no drawing, and the card takes what room there is.
  const low = keyboard && editing === null && !flipped && toType !== null;
  const show = () => {
    Keyboard.dismiss();
    session.show();
  };

  const loadMedia = async (name: string) => {
    const file = (await engine!.media([name])).get(name);
    if (!file) return null;
    // A video crosses to the card face as one string, and a big one can close the app.
    return isVideoName(name) && file.bytes.length > MAX_VIDEO_BYTES ? TOO_BIG_URL : dataUrl(file);
  };

  // At least this tall: large text makes a button taller.
  const big: ViewStyle = { minHeight: s.rateH, paddingVertical: s.space2, borderRadius: s.radiusMd, alignItems: "center", justifyContent: "center" };
  const label = { fontFamily: font.display, fontSize: s.textLg } as const;
  return (
    <Ground>
      <KeyboardAvoidingView behavior="padding" enabled={editing === null} style={{ flex: 1 }}>
      {!low && <Scene cover={deck.cover} height={insets.top + 90} progress={progress} />}
      <View style={{ flex: 1, padding: s.space4, paddingTop: low ? insets.top + s.space2 : s.space4, paddingBottom: s.space4 + (low ? 0 : insets.bottom), gap: low ? s.space2 : s.space4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: s.space3 }}>
          <View importantForAccessibility="no-hide-descendants" style={{ width: 44, height: 44, borderRadius: s.radiusSm, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
            <Text style={{ fontSize: s.textXl }}>{deck.emoji}</Text>
          </View>
          {/* As on the web at this width: the count under the name, so Undo does not cut the name. */}
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" numberOfLines={fontScale > 1 ? 2 : 1} style={{ fontFamily: font.display, fontSize: s.textLg, color: c.text }}>{deck.name}</Text>
            <Text style={{ fontFamily: font.uiBold, fontSize: s.textSm, color: c.textMutedStrong }}>{formatCount(left)} left</Text>
          </View>
          <View style={{ flexDirection: "row", gap: s.space2 }}>
            {canUndo && (
              <Round label="Undo" onPress={() => void session.undo()}>
                <Path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
              </Round>
            )}
            <Round label="Edit card" disabled={!playable} onPress={() => setEditing(card.id)}>
              <Path d="M4 20l4.2-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20zM14 7l3 3" />
            </Round>
            <Round label="Exit" onPress={onExit}>
              <Path d="M6 6l12 12M18 6L6 18" />
            </Round>
          </View>
        </View>

        <View style={{ flex: 1, backgroundColor: c.surface, borderRadius: s.radiusLg, overflow: "hidden", borderWidth: isDark ? 1 : 0, borderColor: c.line }}>
          {/* The star has a strip of its own, so text never goes under it. A press beside it shows the answer too. */}
          <Pressable accessible={false} onPress={show} style={{ height: 48, alignItems: "flex-end", paddingHorizontal: s.space1, paddingTop: s.space1 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Star" accessibilityState={{ selected: card.starred }} onPress={() => void star(card.id, !card.starred)} style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? c.line : "transparent" })}>
              <IconStar size={22} color={card.starred ? c.text : c.textMuted} fill={card.starred ? c.progress : "none"} />
            </Pressable>
          </Pressable>
          <CardFace
            key={face}
            // Expo's own web view. Not react-native-webview: it writes the first props into the page as a JavaScript
            // template string, so card text with a backtick or ${...} would run as code.
            dom={{
              // A sound starts from the play button, and it has to be read from the deck first.
              mediaPlaybackRequiresUserAction: false,
              onRenderProcessGone: replaceFace,
              onContentProcessDidTerminate: replaceFace,
              overScrollMode: "never",
              scrollEnabled: false,
              style: { backgroundColor: "transparent" },
            }}
            card={{ kind: card.kind, front: card.front, back: card.back, occlusion: card.occlusion }}
            cardKey={key}
            answerShown={flipped}
            quiet={editing !== null}
            autoPlay={autoPlay}
            isDark={isDark}
            imageMax={Math.round(height * 0.4)}
            low={low}
            onShow={async () => show()}
            loadMedia={loadMedia}
            onSay={async (line) => toast(line)}
          />
        </View>

        {!playable ? (
          <Pressable accessibilityRole="button" onPress={() => void session.skip()} style={({ pressed }) => [big, { borderWidth: 2, borderColor: c.text }, pressed && { opacity: 0.85 }]}>
            <Text style={[label, { color: c.text }]}>Skip</Text>
          </Pressable>
        ) : flipped && intervals ? (
          <View style={{ gap: s.space3 }}>
          {result && <Compared result={result} typed={typed} expected={toType!.answer} answer={showsAnswer(card, toType!.answer) ? undefined : toType!.answer} />}
          <View style={{ flexDirection: "row", gap: s.space3 }}>
            {RATINGS.map((r) => {
              const good = r === "good";
              return (
                <Pressable accessibilityRole="button" key={r} onPress={() => void session.rate(r)} style={({ pressed }) => [big, { flex: 1, gap: s.space1, backgroundColor: good ? c.accent : isDark ? "transparent" : c.bg, borderWidth: !good && isDark ? 1.5 : 0, borderColor: c.line }, pressed && { opacity: 0.85 }]}>
                  <Text style={[label, { color: good ? c.onAccent : c.text }]}>{RATING_LABEL[r]}</Text>
                  <Text style={{ fontFamily: font.uiBold, fontSize: s.textXs, color: good ? c.onAccent : c.textMutedStrong }}>{formatInterval(intervals[r])}</Text>
                </Pressable>
              );
            })}
          </View>
          </View>
        ) : (
          <View style={{ gap: low ? s.space2 : s.space3 }}>
            {toType && <TypeAnswer key={key} value={typed} onChange={(text) => setTyping({ card: key, text })} onShow={show} />}
            <Pressable accessibilityRole="button" onPress={show} style={({ pressed }) => [big, low && { minHeight: s.controlH }, { backgroundColor: c.accent }, pressed && { opacity: 0.85 }]}>
              <Text style={[label, { color: c.onAccent }]}>Show answer</Text>
            </Pressable>
          </View>
        )}
      </View>
      </KeyboardAvoidingView>
      {editing !== null && (
        <CardEditor
          key={editing}
          cardId={editing}
          onClose={() => {
            setEditing(null);
            void session.refresh();
          }}
          onRestored={() => void session.putBack()}
        />
      )}
    </Ground>
  );
}

function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const subs = [Keyboard.addListener("keyboardDidShow", () => setOpen(true)), Keyboard.addListener("keyboardDidHide", () => setOpen(false))];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  return open;
}

/** A round button of the header, with its icon drawn in lines. */
function Round({ label, disabled, onPress, children }: { label: string; disabled?: boolean; onPress: () => void; children: ReactNode }) {
  const { c, isDark } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: isDark ? "transparent" : c.bg, borderWidth: isDark ? 1.5 : 0, borderColor: c.line, opacity: disabled ? 0.4 : pressed ? 0.85 : 1 })}>
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={c.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">{children}</Svg>
    </Pressable>
  );
}

function Done({ run, deck, flat, onBack, onDecks, onStudy }: { run: Run; deck: FlatDeck; flat: FlatDeck[]; onBack: () => void; onDecks: () => void; onStudy: (deckId: number, kind?: RunKind) => void }) {
  const { c, s } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { engine } = useEngine();
  const [nextDue, setNextDue] = useState<string | null>(null);
  const [ahead, setAhead] = useState(0);

  // Reviews of tomorrow that can be done now.
  useEffect(() => {
    let live = true;
    engine?.countAhead(deck.id).then((n) => live && setAhead(n), (e) => console.error(e));
    return () => {
      live = false;
    };
  }, [engine, deck.id]);

  // When the next card comes, if one will.
  useEffect(() => {
    let live = true;
    engine?.nextDue(deck.id).then((due) => live && setNextDue(due === null ? null : nextDueLine(due, Date.now())), (e) => console.error(e));
    return () => {
      live = false;
    };
  }, [engine, deck.id]);

  const { title, line, other, otherName, more, ahead: early } = doneView(flat, deck, run.summary(), nextDue, run.picked, ahead);
  return (
    <Ground>
      {/* The web's strip here is 5 to 2: the sun is seen to set. */}
      <Scene cover={deck.cover} height={insets.top + (width * 2) / 5} sunDown />
      <ScrollView contentContainerStyle={{ padding: s.space4, paddingTop: s.space8, paddingBottom: s.space4 + insets.bottom, gap: s.space8 }}>
        <View accessibilityLiveRegion="polite" style={{ gap: s.space2 }}>
          <Text accessibilityRole="header" style={{ fontFamily: font.displayBlack, fontSize: s.text2xl, textAlign: "center", color: c.text }}>{title}</Text>
          {line !== "" && <Text style={{ fontFamily: font.ui, fontSize: s.textLg, textAlign: "center", color: c.textMuted }}>{line}</Text>}
        </View>
        <View style={{ gap: s.space3 }}>
          {other && <Pill label={`Study ${otherName} next`} onPress={() => onStudy(other.id)} />}
          {/* "Study these" started on the deck screen, which is under this one. */}
          {run.picked && <Pill label="Back to deck" onPress={onBack} />}
          <Pill primary={!other && !run.picked} label="Back to decks" onPress={run.picked ? onDecks : onBack} />
          {more && <Pill primary={false} label={`Study ${STUDY_MORE} more`} onPress={() => onStudy(deck.id, { more: STUDY_MORE })} />}
          {early && <Pill primary={false} label={early} onPress={() => onStudy(deck.id, { ahead: true })} />}
        </View>
      </ScrollView>
    </Ground>
  );
}
