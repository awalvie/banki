import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { canEdit, flatDecks, type Card, type MovedCards } from "../../app/src/engine";
import { movedText } from "../../app/src/shell/card-actions";
import { FORMATTED_LINE, nextNote } from "../../app/src/shell/editor-words";
import { failedLine } from "../../app/src/shell/failed";
import { addedPictures, NOT_A_PICTURE, type EditedPicture } from "../../app/src/shell/picture-rules";
import { formState, openedPictures, openSides, openTexts, type Side, type Texts } from "./card-form";
import { plainText } from "./card-text";
import { DeckField, DeckList } from "./deck-picker";
import { useEngine } from "./engine-context";
import { Check, Field, TextAction, type Input } from "./field";
import { PictureButtons, Pictures, usePictures } from "./pictures";
import { Sheet, SheetText } from "./sheet";
import { font, useTheme } from "./theme";
import { useToast } from "./toast";
import { ButtonRow, Pill } from "./ui";

/** `cardId`: edit that card. `deckId`: add a card to that deck. */
type EditorProps = ({ cardId: number; deckId?: never } | { cardId?: never; deckId: number }) & {
  onClose: () => void;
  /** Undo on the toast brought back a card that was deleted or paused. The editor may be gone by then. */
  onRestored?: () => void;
};

/**
 * The card editor, a sheet over any screen (app/src/shell/editor.tsx). Show it to edit or add, and take it away
 * in `onClose`. A card that is gone closes it. A card banki cannot edit opens read-only.
 */
export function CardEditor({ cardId, deckId, onClose, onRestored }: EditorProps) {
  const { engine } = useEngine();
  const [card, setCard] = useState<Card | null>(null);

  useEffect(() => {
    if (!engine || cardId === undefined) return;
    let live = true;
    engine.getCard(cardId).then(
      (found) => live && (found ? setCard(found) : onClose()),
      (e) => {
        console.error(e);
        if (live) onClose();
      },
    );
    return () => void (live = false);
    // `onClose` is new at every render of the screen under the editor.
  }, [engine, cardId]);

  if (cardId === undefined) return <CardForm deckId={deckId} onClose={onClose} />;
  if (!card) return null;
  return canEdit(card) ? <CardForm card={card} onClose={onClose} onRestored={onRestored} /> : <ReadOnlyCard card={card} onClose={onClose} onRestored={onRestored} />;
}

/** Pause card / Unpause card, with a toast that can take it back. `after` runs once the card is changed. */
function usePause(card: Card | undefined, after: () => void, onRestored?: () => void) {
  const { change } = useEngine();
  const toast = useToast();
  const [paused, setPaused] = useState(card?.paused ?? false);
  const [busy, setBusy] = useState(false);
  const set = async (to: boolean) => {
    await change((e) => e.setPaused([card!.id], to));
    setPaused(to);
  };
  const failed = (to: boolean) => (e: unknown) => {
    console.error(e);
    toast(failedLine(e, `banki couldn't ${to ? "pause" : "unpause"} the card.`));
  };
  const toggle = async () => {
    if (!card || busy) return;
    const to = !paused;
    setBusy(true);
    try {
      await set(to);
      toast(to ? "Card paused." : "Card unpaused.", { label: "Undo", onPress: () => void set(!to).then(() => !to || onRestored?.()).catch(failed(!to)) });
      after();
    } catch (e) {
      failed(to)(e);
    }
    setBusy(false);
  };
  return { paused, busy, toggle: () => void toggle() };
}

function ReadOnlyCard({ card, onClose, onRestored }: { card: Card; onClose: () => void; onRestored?: () => void }) {
  const { c, s } = useTheme();
  const pause = usePause(card, onClose, onRestored);
  const { decks, change } = useEngine();
  const toast = useToast();
  const flat = flatDecks(decks);
  const [deckId, setDeckId] = useState(card.deckId);
  const [choosing, setChoosing] = useState(false);
  // There is no Save here, so a new deck moves the card at once.
  const move = async (to: number) => {
    setChoosing(false);
    if (to === deckId) return;
    try {
      const from = deckId;
      const moved = await change((e) => e.moveCards([card.id], to));
      setDeckId(to);
      toast(movedText(flat, to, moved.ids.length), {
        label: "Undo",
        onPress: () =>
          void change(() => moved.undo()).then(() => setDeckId(from), (e) => {
            console.error(e);
            toast(failedLine(e, "banki couldn't move the card back."));
          }),
      });
    } catch (e) {
      console.error(e);
      toast(failedLine(e, "banki couldn't move the card."));
    }
  };
  if (choosing) {
    return (
      <Sheet open title="Deck" onClose={() => setChoosing(false)}>
        <DeckList decks={flat} chosen={deckId} onPick={(d) => d && void move(d.id)} />
      </Sheet>
    );
  }
  return (
    <Sheet open title="Card" onClose={onClose}>
      <DeckField decks={flat} value={deckId} onPress={() => setChoosing(true)} />
      <View style={{ gap: s.space3, padding: s.space5, backgroundColor: c.bg, borderRadius: s.radiusLg }}>
        <Text style={{ fontFamily: font.display, fontSize: s.textLg, color: c.text }}>{plainText(card.front)}</Text>
        {card.back !== "" && <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.textMuted }}>{plainText(card.back)}</Text>}
      </View>
      <SheetText>{card.kind === "cloze" ? "banki can't edit cloze cards yet." : "banki can't edit this card type yet."}</SheetText>
      <Pill label="Close" onPress={onClose} />
      <More><TextAction label={pause.paused ? "Unpause card" : "Pause card"} disabled={pause.busy} onPress={pause.toggle} /></More>
    </Sheet>
  );
}

/** The quiet actions of a card, set apart under a line. */
function More({ children }: { children: React.ReactNode }) {
  const { c, s } = useTheme();
  return <View style={{ alignItems: "flex-start", paddingTop: s.space2, borderTopWidth: 1, borderColor: c.line }}>{children}</View>;
}

function CardForm({ deckId, card, onClose, onRestored }: { deckId?: number; card?: Card; onClose: () => void; onRestored?: () => void }) {
  const { c, s } = useTheme();
  const { engine, change, decks } = useEngine();
  const toast = useToast();
  const flat = flatDecks(decks);
  // What the card holds when it opens. Only a field you changed is written back.
  const [opened] = useState(() => openSides(card));
  const [texts, setTexts] = useState<Texts>(() => openTexts(opened));
  // The pictures of each side, apart from the text.
  const [pictures, setPictures] = useState<Record<Side, EditedPicture[]>>(() => openedPictures(opened));
  const adding = usePictures((side, picture) => setPictures((p) => ({ ...p, [side]: [...p[side], picture] })));
  // The deck of the card. A new card starts in the deck you are on.
  const home = card?.deckId ?? deckId!;
  const [target, setTarget] = useState(home);
  const [choosing, setChoosing] = useState(false);
  // An empty field is named only after you leave it, or try to save.
  const [passed, setPassed] = useState({ front: false, back: false });
  const [tried, setTried] = useState(false);
  // Kept for the next card while the editor is open.
  const [reversed, setReversed] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const fields = { front: useRef<Input>(null), back: useRef<Input>(null) };
  // "Save and add another" moves the focus. That is not leaving an empty field.
  const moved = useRef(false);
  const state = formState(opened, texts, !card, pictures);
  const moving = card !== undefined && target !== home;
  const dirty = state.dirty || moving || adding.busy;
  const canSave = !busy && !adding.busy && engine !== null;
  const first: Side = opened.front ? "front" : "back";
  const focus = () => fields[first].current?.focus();

  // With nothing typed, Pause closes the editor, like Delete card. With typed text it stays, so nothing is lost.
  const pause = usePause(card, () => {
    if (!dirty) onClose();
  }, onRestored);

  const close = () => {
    if (asking) setAsking(false);
    else if (choosing) setChoosing(false);
    else if (dirty) setAsking(true);
    else onClose();
  };

  const save = async (another: boolean) => {
    if (!canSave) return;
    if (state.empty.front || state.empty.back) return setTried(true);
    setBusy(true);
    let elsewhere: MovedCards | undefined;
    try {
      const text = state.write();
      const added = addedPictures([...pictures.front, ...pictures.back]);
      await change((e) => (card ? e.editCard(card.id, text, added) : e.addCard(target, { front: text.front!, back: text.back! }, { reversed, pictures: added })));
      // The text first: a card that leaves the deck closes this editor.
      if (moving) elsewhere = await change((e) => e.moveCards([card.id], target));
    } catch (e) {
      console.error(e);
      toast(failedLine(e, "banki couldn't save the card."));
      setBusy(false);
      return;
    }
    if (elsewhere) {
      const { undo, ids } = elsewhere;
      toast(movedText(flat, target, ids.length), {
        label: "Undo",
        onPress: () =>
          void change(() => undo()).catch((e) => {
            console.error(e);
            toast(failedLine(e, "banki couldn't move the card back."));
          }),
      });
    } else toast("Card saved.");
    setBusy(false);
    if (another && !card) {
      setTexts({ front: "", back: "" });
      setPictures({ front: [], back: [] });
      adding.clear();
      setPassed({ front: false, back: false });
      setTried(false);
      moved.current = !fields.front.current?.isFocused();
      fields.front.current?.focus();
    } else onClose();
  };

  const remove = async () => {
    if (!card || busy) return;
    setBusy(true);
    try {
      const deleted = await change((e) => e.deleteCard(card.id));
      onClose();
      toast("Card deleted.", {
        label: "Undo",
        onPress: () =>
          void change(() => deleted.undo())
            .then(() => onRestored?.())
            .catch((e) => {
              console.error(e);
              toast(failedLine(e, "banki couldn't bring the card back."));
            }),
      });
    } catch (e) {
      console.error(e);
      toast(failedLine(e, "banki couldn't delete the card."));
      setBusy(false);
    }
  };

  const side = (name: Side) => {
    const label = name === "front" ? "Front" : "Back";
    const field = opened[name];
    // A side banki cannot write back to one field: its text, and why there is no box.
    if (!field) {
      return (
        <View style={{ gap: s.space2 }}>
          <Text style={{ fontFamily: font.display, fontSize: s.textSm, color: c.text }}>{label}</Text>
          <View style={{ padding: s.space4, backgroundColor: c.bg, borderRadius: s.radiusMd }}>
            <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.textMuted }}>{plainText(card![name])}</Text>
          </View>
          <Note>banki can't edit this side yet.</Note>
        </View>
      );
    }
    return (
      <View style={{ gap: s.space2 }}>
        <Field
          ref={fields[name]}
          label={label}
          multiline
          value={texts[name]}
          onChangeText={(text) => setTexts((now) => ({ ...now, [name]: text }))}
          onFocus={() => (moved.current = false)}
          onBlur={() => !moved.current && setPassed((p) => ({ ...p, [name]: true }))}
          error={state.empty[name] && (passed[name] || tried) ? `Write something on the ${name}.` : undefined}
          note={state.formattedUnder === name ? FORMATTED_LINE : undefined}
          corner={<PictureButtons side={name} onPick={(source) => void adding.take(name, source)} />}
        />
        <Pictures side={name} pictures={pictures[name]} onRemove={(at) => setPictures((p) => ({ ...p, [name]: p[name].filter((_, i) => i !== at) }))} />
        {adding.refused === name && <Text accessibilityRole="alert" style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.dangerText }}>{NOT_A_PICTURE}</Text>}
      </View>
    );
  };

  if (asking) {
    return (
      <Sheet open title={card ? "Discard your changes?" : "Discard this card?"} onClose={close}>
        <ButtonRow>
          <Pill label="Keep editing" onPress={() => setAsking(false)} style={{ flex: 1 }} />
          <Pill danger label="Discard" onPress={onClose} style={{ flex: 1 }} />
        </ButtonRow>
      </Sheet>
    );
  }

  if (choosing) {
    return (
      <Sheet open title="Deck" onClose={close}>
        <DeckList
          decks={flat}
          chosen={target}
          onPick={(d) => {
            if (d) setTarget(d.id);
            setChoosing(false);
          }}
        />
      </Sheet>
    );
  }

  return (
    // A new card starts with the keyboard up. An old one waits for a touch, so the whole card is in view.
    <Sheet open title={card ? "Edit card" : "Add card"} onClose={close} onShow={card ? undefined : focus}>
      <DeckField decks={flat} value={target} onPress={() => setChoosing(true)} />
      {side("front")}
      {side("back")}
      {!card && <Check label="Also ask back to front" checked={reversed} onChange={setReversed} />}
      {card?.linked && <Note>{card.cardsChanged > 2 ? `All ${card.cardsChanged} cards change when you save.` : "Both cards change when you save."}</Note>}
      {card && state.formattedUnder === null && <Note>{nextNote({ ...card, paused: pause.paused }, Date.now())}</Note>}
      {!card && <Pill primary={false} label="Save and add another" disabled={!canSave} onPress={() => void save(true)} />}
      <ButtonRow>
        <Pill primary={false} label="Cancel" onPress={close} style={{ flex: 1 }} />
        <Pill label="Save" disabled={!canSave} onPress={() => void save(false)} style={{ flex: 1 }} />
      </ButtonRow>
      {card && (
        <More>
          <TextAction label={pause.paused ? "Unpause card" : "Pause card"} disabled={pause.busy} onPress={pause.toggle} />
          <TextAction danger label="Delete card" disabled={busy} onPress={() => void remove()} />
        </More>
      )}
    </Sheet>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  const { c, s } = useTheme();
  return <Text style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMuted }}>{children}</Text>;
}
