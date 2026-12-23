import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { COVERS, EMOJI, flatDecks, MAX_NAME, type CoverId, type DeckNode, type EmojiId, type FlatDeck, type NewOrder } from "../../app/src/engine";
import { deckPlaces, madeSubDeckText, movedDeckText } from "../../app/src/shell/card-actions";
import { COVER_LABEL, DECK_MENU, deleteDeckLine, EMOJI_LABEL, type DeckDialog } from "../../app/src/shell/deck-words";
import { failedLine } from "../../app/src/shell/failed";
import { apkgFileName } from "../../app/src/shell/format";
import { Busy, painted } from "./busy";
import { DeckList } from "./deck-picker";
import { useEngine } from "./engine-context";
import { Field, type Input } from "./field";
import { saveFile } from "./files";
import { Scene } from "./scene";
import { Sheet, SheetText } from "./sheet";
import { StudyForm } from "./study-form";
import { font, useTheme } from "./theme";
import { useToast } from "./toast";
import { ButtonRow, Chip, Pill } from "./ui";

// The deck menu and its dialogs (app/src/shell/deck-menu.tsx and deck-dialogs.tsx), all in one sheet.

type Dialog = "menu" | DeckDialog;
const ORDERS: [NewOrder, string][] = [["added", "As added"], ["mixed", "Mixed"]];
/** The web says "Type and read aloud". The phone cannot read aloud yet. */
const STUDY_LABEL = "Type the answer";

function Actions({ onClose, cta, onPress, disabled, danger }: { onClose: () => void; cta: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <ButtonRow>
      <Pill primary={false} label="Cancel" onPress={onClose} style={{ flex: 1 }} />
      <Pill danger={danger} label={cta} disabled={disabled} onPress={onPress} style={{ flex: 1 }} />
    </ButtonRow>
  );
}

/** One name field: a new deck and a new name. `ref` lets the sheet focus it. */
function NameForm({ ref, start, cta, onSave, onClose }: { ref: React.Ref<Input>; start: string; cta: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(start);
  const ok = name.trim().length > 0;
  const save = () => ok && onSave(name.trim());
  return (
    <>
      <Field ref={ref} label="Name" value={name} onChangeText={setName} maxLength={MAX_NAME} returnKeyType="done" onSubmitEditing={save} />
      <Actions onClose={onClose} cta={cta} disabled={!ok} onPress={save} />
    </>
  );
}

/** New deck, then the new deck opens. */
export function NewDeckSheet({ open, onClose, onMade }: { open: boolean; onClose: () => void; onMade: (id: number) => void }) {
  const { change } = useEngine();
  const toast = useToast();
  const field = useRef<Input>(null);
  // Two presses must not make two decks.
  const busy = useRef(false);
  const create = async (name: string) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const deck = await change((e) => e.createDeck(name));
      onClose();
      onMade(deck.id);
    } catch (e) {
      console.error(e);
      toast(failedLine(e, "banki couldn't save that."));
    } finally {
      busy.current = false;
    }
  };
  return (
    <Sheet open={open} title="New deck" onClose={onClose} onShow={() => field.current?.focus()}>
      <NameForm ref={field} start="" cta="Create" onClose={onClose} onSave={(name) => void create(name)} />
    </Sheet>
  );
}

function CoverForm({ deck, onSave, onClose }: { deck: DeckNode; onSave: (c: { cover: CoverId; emoji: EmojiId }) => void; onClose: () => void }) {
  const { c, s, isDark } = useTheme();
  const [cover, setCover] = useState<CoverId>(deck.cover);
  const [emoji, setEmoji] = useState<EmojiId>(deck.emoji);
  const label = { fontFamily: font.display, fontSize: s.textSm, color: c.text } as const;
  const ring = (on: boolean) => ({ borderWidth: 3, borderColor: on ? c.accent : "transparent", borderRadius: s.radiusMd, padding: s.space1 });
  return (
    <>
      <Text style={label}>Drawing</Text>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: s.space3 }}>
        {COVERS.map((id) => (
          <Pressable key={id} accessibilityRole="radio" accessibilityLabel={COVER_LABEL[id]} accessibilityState={{ checked: cover === id }} onPress={() => setCover(id)} style={[ring(cover === id), { flex: 1 }]}>
            <View style={{ borderRadius: s.radiusSm, overflow: "hidden" }}><Scene cover={id} height={56} fill /></View>
          </Pressable>
        ))}
      </View>
      <Text style={label}>Emoji</Text>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", rowGap: s.space2 }}>
        {EMOJI.map((e) => (
          <View key={e} style={{ width: "25%", paddingHorizontal: s.space1 }}>
            <Pressable accessibilityRole="radio" accessibilityLabel={EMOJI_LABEL[e]} accessibilityState={{ checked: emoji === e }} onPress={() => setEmoji(e)} style={ring(emoji === e)}>
              <View style={{ height: s.controlH, alignItems: "center", justifyContent: "center", borderRadius: s.radiusSm, backgroundColor: isDark ? c.bgSunk : c.bg }}>
                <Text allowFontScaling={false} style={{ fontSize: s.textXl }}>{e}</Text>
              </View>
            </Pressable>
          </View>
        ))}
      </View>
      <Actions onClose={onClose} cta="Save" onPress={() => onSave({ cover, emoji })} />
    </>
  );
}

function PerDayForm({ ref, deck, onSave, onClose }: { ref: React.Ref<Input>; deck: DeckNode; onSave: (count: number, order: NewOrder) => void; onClose: () => void }) {
  const { c, s } = useTheme();
  const [count, setCount] = useState(String(deck.newPerDay));
  const [order, setOrder] = useState(deck.newOrder);
  const save = () => count !== "" && onSave(Number(count), order);
  return (
    <>
      <Field ref={ref} label="New cards a day" value={count} onChangeText={(text) => setCount(text.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={5} selectTextOnFocus returnKeyType="done" onSubmitEditing={save} style={{ width: 120 }} />
      <Text style={{ fontFamily: font.display, fontSize: s.textSm, color: c.text }}>Order of new cards</Text>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: s.space2 }}>
        {ORDERS.map(([id, label]) => <Chip key={id} role="radio" label={label} on={order === id} onPress={() => setOrder(id)} />)}
      </View>
      <Actions onClose={onClose} cta="Save" disabled={count === ""} onPress={save} />
    </>
  );
}

/** The deck menu. Show it to open it, and take it away in `onClose`. `onDeleted` leaves the deck's screen. */
export function DeckMenu({ deck, onClose, onDeleted }: { deck: DeckNode; onClose: () => void; onDeleted: () => void }) {
  const { c, s } = useTheme();
  const { engine, change, decks } = useEngine();
  const toast = useToast();
  const router = useRouter();
  const flat = flatDecks(decks);
  const targets = deckPlaces(flat, deck);
  const atTop = deck.parentId === null;
  // Move deck shows only when the deck has a place to go.
  const menu = DECK_MENU.map((group) => group.filter((item) => item.id !== "move" || targets.length > 0 || !atTop)).filter((group) => group.length > 0).map((group) => (group.some((item) => item.id === "export") ? [{ id: "progress", label: "Progress", danger: false }, ...group] : group));
  const [dialog, setDialog] = useState<Dialog>("menu");
  const [exporting, setExporting] = useState(false);
  const field = useRef<Input>(null);
  const close = () => {
    if (!exporting) onClose();
  };
  const failed = (line: string) => (e: unknown) => {
    console.error(e);
    toast(failedLine(e, line));
  };

  // Close when the save works. If it fails the dialog stays open, with what you typed.
  const save = (run: () => Promise<unknown>) => void run().then(close, failed("banki couldn't save that."));

  const remove = () =>
    save(async () => {
      await change((e) => e.deleteDeck(deck.id));
      onDeleted();
      toast(`Deleted ${deck.name}.`, {
        label: "Undo",
        onPress: () => void change((e) => e.undeleteDeck(deck.id)).catch(failed("banki couldn't bring it back.")),
      });
    });

  /** A toast with Undo for a write on the deck tree. */
  const undoToast = (text: string, undo: () => Promise<unknown>, line: string) => toast(text, { label: "Undo", onPress: () => void undo().catch(failed(line)) });

  const move = async (to: FlatDeck | null) => {
    onClose();
    try {
      const moved = await change((e) => e.moveDeck(deck.id, to?.id ?? null));
      undoToast(movedDeckText(flat, deck, to, moved.deck.name), () => change(() => moved.undo()), "banki couldn't move the deck back.");
    } catch (e) {
      failed("banki couldn't move the deck.")(e);
    }
  };

  const addSubDeck = (name: string) =>
    save(async () => {
      const sub = await change((e) => e.createDeck(name, deck.id));
      router.push({ pathname: "/deck/[id]", params: { id: String(sub.id) } });
      undoToast(madeSubDeckText(sub.name, deck.name), async () => {
        await change((e) => e.deleteDeck(sub.id));
        router.dismissTo({ pathname: "/deck/[id]", params: { id: String(deck.id) } });
      }, "banki couldn't undo that.");
    });

  const openProgress = () => {
    onClose();
    router.push({ pathname: "/progress", params: { deck: String(deck.id) } });
  };

  const exportDeck = async () => {
    if (!engine || exporting) return;
    setExporting(true);
    try {
      await painted();
      if (!(await saveFile(apkgFileName(deck.name), await engine.exportApkg(deck.id)))) return;
      onClose();
      toast(`Exported ${deck.name}.`);
    } catch (e) {
      console.error(e);
      onClose();
      toast(failedLine(e, "banki couldn't export that deck."), { label: "Try again", onPress: () => void exportDeck() });
    } finally {
      setExporting(false);
    }
  };

  const title = { menu: deck.name, subDeck: "New sub-deck", move: `Move ${deck.name}`, rename: "Rename deck", cover: "Change cover", perDay: deck.name, study: STUDY_LABEL, delete: `Delete ${deck.name}?` }[dialog];
  return (
    <Sheet open title={title} onClose={close}>
      {exporting ? (
        <Busy line={`Exporting ${deck.name}…`} />
      ) : dialog === "menu" ? (
        <View>
          {menu.map((group, i) => (
            <View key={group[0]!.id}>
              {i > 0 && <View style={{ height: 1, marginVertical: s.space2, marginHorizontal: s.space1, backgroundColor: c.line }} />}
              {group.map((item) => (
                <Pressable key={item.id} accessibilityRole="button" onPress={() => (item.id === "progress" ? openProgress() : item.id === "export" ? void exportDeck() : setDialog(item.id as Dialog))} style={({ pressed }) => ({ minHeight: 52, justifyContent: "center", paddingHorizontal: s.space3, borderRadius: s.radiusSm, backgroundColor: pressed ? c.bgSunk : "transparent" })}>
                  <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: item.danger ? c.dangerText : c.text }}>{item.id === "study" ? STUDY_LABEL : item.label}</Text>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      ) : dialog === "subDeck" ? (
        <Focused field={field}><NameForm ref={field} start="" cta="Create" onClose={close} onSave={(name) => void addSubDeck(name)} /></Focused>
      ) : dialog === "move" ? (
        <DeckList decks={targets} top={!atTop} onPick={(to) => void move(to)} />
      ) : dialog === "rename" ? (
        <Focused field={field}><NameForm ref={field} start={deck.name} cta="Save" onClose={close} onSave={(name) => save(() => change((e) => e.renameDeck(deck.id, name)))} /></Focused>
      ) : dialog === "cover" ? (
        <CoverForm deck={deck} onClose={close} onSave={(cover) => save(() => change((e) => e.setCover(deck.id, cover)))} />
      ) : dialog === "study" ? (
        <StudyForm deck={deck} onClose={close} onSave={(o) => save(() => change((e) => e.setStudyOptions(deck.id, o)))} />
      ) : dialog === "perDay" ? (
        <Focused field={field}><PerDayForm ref={field} deck={deck} onClose={close} onSave={(n, order) => save(() => change(async (e) => {
          await e.setNewPerDay(deck.id, n);
          await e.setNewOrder(deck.id, order);
        }))} /></Focused>
      ) : (
        <>
          {deleteDeckLine(deck) !== "" && <SheetText>{deleteDeckLine(deck)}</SheetText>}
          <Actions onClose={close} cta="Delete" danger onPress={remove} />
        </>
      )}
    </Sheet>
  );
}

/** Focuses a field of a sheet that is open already. */
function Focused({ field, children }: { field: React.RefObject<Input | null>; children: React.ReactNode }) {
  useEffect(() => {
    const timer = setTimeout(() => field.current?.focus(), 100);
    return () => clearTimeout(timer);
  }, [field]);
  return children;
}
