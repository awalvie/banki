import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { COVERS, EMOJI, MAX_NAME, type CoverId, type DeckNode, type EmojiId } from "../../app/src/engine";
import { COVER_LABEL, DECK_MENU, deleteDeckLine, EMOJI_LABEL, type DeckMenuItem } from "../../app/src/shell/deck-words";
import { failedLine } from "../../app/src/shell/failed";
import { apkgFileName } from "../../app/src/shell/format";
import { Busy, painted } from "./busy";
import { useEngine } from "./engine-context";
import { Field, type Input } from "./field";
import { saveFile } from "./files";
import { Scene } from "./scene";
import { Sheet, SheetText } from "./sheet";
import { font, useTheme } from "./theme";
import { useToast } from "./toast";
import { ButtonRow, Pill } from "./ui";

// The deck menu and its dialogs (app/src/shell/deck-menu.tsx and deck-dialogs.tsx), all in one sheet.

/** Sub-decks and moving are not on the phone yet. */
const NOT_HERE: DeckMenuItem["id"][] = ["subDeck", "move", "study"];
const MENU = DECK_MENU.map((group) => group.filter((item) => !NOT_HERE.includes(item.id))).filter((group) => group.length > 0);

type Dialog = "menu" | "rename" | "cover" | "perDay" | "delete";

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

function PerDayForm({ ref, deck, onSave, onClose }: { ref: React.Ref<Input>; deck: DeckNode; onSave: (count: number) => void; onClose: () => void }) {
  const [count, setCount] = useState(String(deck.newPerDay));
  const save = () => count !== "" && onSave(Number(count));
  return (
    <>
      <Field ref={ref} label="New cards a day" value={count} onChangeText={(text) => setCount(text.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={5} selectTextOnFocus returnKeyType="done" onSubmitEditing={save} style={{ width: 120 }} />
      <Actions onClose={onClose} cta="Save" disabled={count === ""} onPress={save} />
    </>
  );
}

/** The deck menu. Show it to open it, and take it away in `onClose`. `onDeleted` leaves the deck's screen. */
export function DeckMenu({ deck, onClose, onDeleted }: { deck: DeckNode; onClose: () => void; onDeleted: () => void }) {
  const { c, s } = useTheme();
  const { engine, change } = useEngine();
  const toast = useToast();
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

  const title = { menu: deck.name, rename: "Rename deck", cover: "Change cover", perDay: deck.name, delete: `Delete ${deck.name}?` }[dialog];
  return (
    <Sheet open title={title} onClose={close}>
      {exporting ? (
        <Busy line={`Exporting ${deck.name}…`} />
      ) : dialog === "menu" ? (
        <View>
          {MENU.map((group, i) => (
            <View key={group[0]!.id}>
              {i > 0 && <View style={{ height: 1, marginVertical: s.space2, marginHorizontal: s.space1, backgroundColor: c.line }} />}
              {group.map((item) => (
                <Pressable key={item.id} accessibilityRole="button" onPress={() => (item.id === "export" ? void exportDeck() : setDialog(item.id as Dialog))} style={({ pressed }) => ({ minHeight: 52, justifyContent: "center", paddingHorizontal: s.space3, borderRadius: s.radiusSm, backgroundColor: pressed ? c.bgSunk : "transparent" })}>
                  <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: item.danger ? c.dangerText : c.text }}>{item.label}</Text>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      ) : dialog === "rename" ? (
        <Focused field={field}><NameForm ref={field} start={deck.name} cta="Save" onClose={close} onSave={(name) => save(() => change((e) => e.renameDeck(deck.id, name)))} /></Focused>
      ) : dialog === "cover" ? (
        <CoverForm deck={deck} onClose={close} onSave={(cover) => save(() => change((e) => e.setCover(deck.id, cover)))} />
      ) : dialog === "perDay" ? (
        <Focused field={field}><PerDayForm ref={field} deck={deck} onClose={close} onSave={(n) => save(() => change((e) => e.setNewPerDay(deck.id, n)))} /></Focused>
      ) : (
        <>
          <SheetText>{deleteDeckLine(deck)}</SheetText>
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
