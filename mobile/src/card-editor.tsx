import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { blankNumbers, canEdit, clozeSpans, flatDecks, nextBlank, NO_BLANKS, parseTags, type Card, type ClozeNote, type MovedCards } from "../../app/src/engine";
import { blankCards, cardCount, goingLine, removedLine } from "../../app/src/shell/blank-words";
import { movedText } from "../../app/src/shell/card-actions";
import { FORMATTED_LINE, formFields, nextNote, type FormField } from "../../app/src/shell/editor-words";
import { failedLine } from "../../app/src/shell/failed";
import { addedPictures, NOT_A_PICTURE, type EditedPicture } from "../../app/src/shell/picture-rules";
import { Blanks, type Selected } from "./blanks";
import { formState, openedPictures, openForm, openTexts, type Side, type Texts } from "./card-form";
import { CardActions, useDelete, useOffer, usePause, useStartAgain } from "./card-more";
import { plainText } from "./card-text";
import { ReadOnlyCard } from "./read-only-card";
import { DeckField, DeckList } from "./deck-picker";
import { useEngine } from "./engine-context";
import { Check, Field, TagsField, TextAction, type Input } from "./field";
import { IconPicture } from "./icons";
import { OcclusionEditor, type HideStart } from "./occlusion-editor";
import { PictureButtons, Pictures, usePictures } from "./pictures";
import { Sheet, useCramped } from "./sheet";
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

  // Set when "Add card" turned into "Hide parts of a picture": what was typed goes along.
  const [hiding, setHiding] = useState<HideStart | null>(null);

  if (cardId === undefined) return hiding ? <OcclusionEditor {...hiding} onClose={onClose} /> : <CardForm deckId={deckId} onClose={onClose} onHide={setHiding} />;
  if (!card) return null;
  if (card.kind === "occlusion") return <OcclusionEditor card={card} onClose={onClose} onRestored={onRestored} />;
  if (card.kind === "cloze") return <ClozeCard card={card} onClose={onClose} onRestored={onRestored} />;
  return canEdit(card) ? <CardForm card={card} onClose={onClose} onRestored={onRestored} /> : <ReadOnlyCard card={card} onClose={onClose} onRestored={onRestored} />;
}

/** A fill-the-blank card: its note is read first, then it opens in the same form as other cards. */
function ClozeCard({ card, onClose, onRestored }: { card: Card; onClose: () => void; onRestored?: () => void }) {
  const { engine } = useEngine();
  const [note, setNote] = useState<ClozeNote | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    engine?.clozeNote(card.id).then((found) => live && setNote(found), (e) => {
      console.error(e);
      if (live) setNote(null);
    });
    return () => void (live = false);
  }, [engine, card.id]);
  if (note === undefined) return null;
  return note ? <CardForm card={card} note={note} onClose={onClose} onRestored={onRestored} /> : <ReadOnlyCard card={card} onClose={onClose} onRestored={onRestored} />;
}

const isSound = (p: EditedPicture) => p.tag.startsWith("[sound:");

function CardForm({ deckId, card, note, onClose, onRestored, onHide }: { deckId?: number; card?: Card; note?: ClozeNote; onClose: () => void; onRestored?: () => void; onHide?: (start: HideStart) => void }) {
  const { c, s } = useTheme();
  const { engine, change, decks } = useEngine();
  const toast = useToast();
  const offer = useOffer();
  const cramped = useCramped();
  const flat = flatDecks(decks);
  // The fields of the form: front and back, or the fields of a fill-the-blank note.
  const [fields] = useState(() => formFields(card, note));
  // What the card holds when it opens. Only a field you changed is written back.
  const [opened] = useState(() => openForm(fields));
  const [texts, setTexts] = useState<Texts>(() => openTexts(opened));
  const setText = (name: string) => (text: string) => setTexts((now) => ({ ...now, [name]: text }));
  // The pictures of each side, apart from the text.
  const [pictures, setPictures] = useState<Record<Side, EditedPicture[]>>(() => openedPictures(opened));
  const adding = usePictures((side, picture) => setPictures((p) => ({ ...p, [side]: [...p[side]!, picture] })));
  // The blanks. A new card is a fill-the-blank card once its front has one.
  const cloze = fields.filter((f) => f.cloze);
  const clozeTexts = cloze.map((f) => texts[f.key]!);
  const numbers = blankNumbers(clozeTexts);
  const openedNumbers = blankNumbers(cloze.map((f) => opened[f.key]!.text));
  const blanked = !!note || (!card && cloze.some((f) => clozeSpans(texts[f.key]!).spans.length > 0));
  // The cards of blanks that are gone, and how many cards there are after a save.
  const going = note ? note.numbers.filter((n) => openedNumbers.includes(n) && !numbers.includes(n)) : [];
  const cards = note ? new Set([...note.numbers.filter((n) => !going.includes(n)), ...numbers.filter((n) => !openedNumbers.includes(n))]).size : numbers.length;
  /** A number that no blank has and none had when the card opened: a new blank never takes over a card. */
  const nextNumber = () => nextBlank([...clozeTexts, ...cloze.map((f) => opened[f.key]!.text)], note?.numbers);
  const refs = useRef(new Map<string, { input: React.RefObject<Input | null>; selected: React.RefObject<Selected> }>());
  const refsOf = (name: string) => {
    if (!refs.current.has(name)) refs.current.set(name, { input: { current: null }, selected: { current: null } });
    return refs.current.get(name)!;
  };
  // The deck of the card. A new card starts in the deck you are on.
  const home = card?.deckId ?? deckId!;
  const [target, setTarget] = useState(home);
  const [choosing, setChoosing] = useState(false);
  // An empty field is named only after you leave it, or try to save.
  const [passed, setPassed] = useState<Record<Side, boolean>>({});
  const [tried, setTried] = useState(false);
  // Kept for the next card while the editor is open.
  const [reversed, setReversed] = useState(false);
  // What the tags field holds when it opens. "Save and add another" keeps the tags for the next card.
  const [openedTags, setOpenedTags] = useState(() => card?.tags.join(" ") ?? "");
  const [tagText, setTagText] = useState(openedTags);
  const tagsChanged = parseTags(tagText).join(" ") !== openedTags;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // "Save and add another" moves the focus. That is not leaving an empty field.
  const moved = useRef(false);
  const state = formState(opened, texts, !card, pictures);
  // A field of an old card that you did not touch is not checked: it is not written. Nor is a note that needs no answer.
  const isEmpty = (name: string) => !note && !(blanked && name === "back") && state.empty[name]!;
  const noBlanks = !!note && numbers.length === 0;
  const moving = card !== undefined && target !== home;
  const dirty = state.dirty || tagsChanged || moving || adding.busy;
  const canSave = !busy && !adding.busy && engine !== null;
  const first = fields.find((f) => f.stored !== null)?.key;
  const focus = () => first !== undefined && refsOf(first).input.current?.focus();

  // With nothing typed, Pause closes the editor, like Delete card. With typed text it stays, so nothing is lost.
  const closeIfClean = () => {
    if (!dirty) onClose();
  };
  const pause = usePause(card, closeIfClean, onRestored);
  const restart = useStartAgain(card, closeIfClean, onRestored);
  const deleting = useDelete(card, onClose, onRestored);

  const close = () => {
    if (asking) setAsking(false);
    else if (choosing) setChoosing(false);
    else if (dirty) setAsking(true);
    else onClose();
  };

  const save = async (another: boolean) => {
    if (!canSave) return;
    if (noBlanks || fields.some((f) => isEmpty(f.key))) return setTried(true);
    setBusy(true);
    let elsewhere: MovedCards | undefined;
    const added = addedPictures(fields.flatMap((f) => pictures[f.key]!));
    const tags = parseTags(tagText);
    let saved = "Card saved.";
    try {
      if (note) {
        const changed = fields.filter((f) => state.written.includes(f.key));
        const done = await change((e) => e.editCloze(card!.id, { fields: changed.map((f) => ({ at: f.at!, value: state.stored(f.key) })), ...(tagsChanged && { tags }) }, added));
        // The deck after the text: a card that leaves the deck closes this editor.
        if (moving && !going.includes(note.number)) elsewhere = await change((e) => e.moveCards([card!.id], target));
        if (done.removed > 0) {
          offer(removedLine(done.removed), done.undo, "banki couldn't bring the card back.", onRestored);
          saved = "";
        }
      } else if (card) {
        await change((e) => e.editCard(card.id, { ...state.write(), ...(tagsChanged && { tags }) }, added));
        // The text first: a card that leaves the deck closes this editor.
        if (moving) elsewhere = await change((e) => e.moveCards([card.id], target));
      } else if (blanked) {
        const made = await change((e) => e.addCloze(target, { text: state.stored("front"), extra: state.stored("back"), tags }, added));
        saved = `${cardCount(made.length)} saved.`;
      } else await change((e) => e.addCard(target, { front: state.stored("front"), back: state.stored("back") }, { reversed, pictures: added, tags }));
    } catch (e) {
      console.error(e);
      toast(failedLine(e, "banki couldn't save the card."));
      setBusy(false);
      return;
    }
    if (elsewhere) offer(movedText(flat, target, elsewhere.ids.length), elsewhere.undo, "banki couldn't move the card back.");
    else if (saved !== "") toast(saved);
    setBusy(false);
    if (another && !card) {
      setTexts(openTexts(opened));
      setPictures(openedPictures(opened));
      adding.clear();
      setPassed({});
      setTried(false);
      setOpenedTags(tags.join(" "));
      const front = refsOf("front").input.current;
      moved.current = !front?.isFocused();
      front?.focus();
    } else onClose();
  };

  /** One field: its text, its pictures, the buttons that add one and its blanks. */
  const side = (field: FormField) => {
    const name = field.key;
    const label = !note && blanked && name === "back" ? "Note on the answer" : field.label;
    // A side banki cannot write back to one field: its text, and why there is no box.
    if (!opened[name]) {
      return (
        <View key={name} style={{ gap: s.space2 }}>
          <Text style={{ fontFamily: font.display, fontSize: s.textSm, color: c.text }}>{label}</Text>
          <View style={{ padding: s.space4, backgroundColor: c.bg, borderRadius: s.radiusMd }}>
            <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.textMuted }}>{plainText(name === "front" ? card!.front : card!.back)}</Text>
          </View>
          <Note>banki can't edit this side yet.</Note>
        </View>
      );
    }
    const { input, selected } = refsOf(name);
    return (
      <View key={name} style={{ gap: s.space2 }}>
        <Field
          ref={input}
          label={label}
          multiline
          value={texts[name]}
          onChangeText={setText(name)}
          onSelectionChange={field.cloze ? (e) => {
            const { start, end } = e.nativeEvent.selection;
            selected.current = { from: start, to: end, text: texts[name]! };
          } : undefined}
          onFocus={() => (moved.current = false)}
          onBlur={() => !moved.current && setPassed((p) => ({ ...p, [name]: true }))}
          error={isEmpty(name) && (passed[name] || tried) ? `Write something on the ${name}.` : undefined}
          note={state.formattedUnder === name ? FORMATTED_LINE : undefined}
          corner={<PictureButtons side={name} onPick={(source) => void adding.take(name, source)} />}
        />
        <Pictures side={name} pictures={pictures[name]!} onRemove={(at) => setPictures((p) => ({ ...p, [name]: p[name]!.filter((_, i) => i !== at) }))} />
        {adding.refused === name && <Text accessibilityRole="alert" style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.dangerText }}>{NOT_A_PICTURE}</Text>}
        {field.cloze && <Blanks inputRef={input} selected={selected} value={texts[name]!} onChange={setText(name)} next={nextNumber} />}
        {/* About all the blanks, so it sits under the last field that can have them. */}
        {name === cloze.at(-1)?.key && (
          <>
            {blanked && cards > 1 && going.length === 0 && <Note>{blankCards(cards, clozeTexts)}</Note>}
            {going.length > 0 && <Note>{goingLine(going)}</Note>}
            {noBlanks && tried && <Text accessibilityRole="alert" style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.dangerText }}>{NO_BLANKS}</Text>}
          </>
        )}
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

  // Always in view, over the keyboard too, so adding many cards is quick.
  const another = !card && <Pill primary={false} label="Save and add another" disabled={!canSave} onPress={() => void save(true)} />;
  const footer = (
    <>
      {!cramped && another}
      <ButtonRow>
        <Pill primary={false} label="Cancel" onPress={close} style={{ flex: 1 }} />
        <Pill label="Save" disabled={!canSave} onPress={() => void save(false)} style={{ flex: 1 }} />
      </ButtonRow>
    </>
  );

  return (
    // A new card starts with the keyboard up. An old one waits for a touch, so the whole card is in view.
    <Sheet open title={card ? "Edit card" : "Add card"} onClose={close} onShow={card ? undefined : focus} footer={footer}>
      <DeckField decks={flat} value={target} onPress={() => setChoosing(true)} />
      {fields.map(side)}
      {!card && !blanked && <Check label="Also ask back to front" checked={reversed} onChange={setReversed} />}
      <TagsField value={tagText} onChange={setTagText} />
      {/* A choice for the start of a card. */}
      {!card && !blanked && !fields.some((f) => pictures[f.key]!.some(isSound)) && (
        <TextAction
          label="Hide parts of a picture"
          icon={<IconPicture color={c.text} />}
          disabled={busy || adding.busy}
          onPress={() => onHide?.({ startDeck: target, header: texts.front!, extra: texts.back!, tags: tagText, picture: fields.flatMap((f) => pictures[f.key]!).find((p) => p.added)?.added })}
        />
      )}
      {card?.linked && !note && <Note>{card.cardsChanged > 2 ? `All ${card.cardsChanged} cards change when you save.` : "Both cards change when you save."}</Note>}
      {card && state.formattedUnder === null && <Note>{nextNote({ ...card, ...(restart.isNew && { state: "new" as const, due: null }), paused: pause.paused }, Date.now())}</Note>}
      {cramped && another}
      {card && <CardActions card={card} pause={pause} restart={restart} remove={deleting} />}
    </Sheet>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  const { c, s } = useTheme();
  return <Text style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMuted }}>{children}</Text>;
}
