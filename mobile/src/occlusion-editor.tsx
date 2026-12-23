import { useEffect, useRef, useState } from "react";
import { Image, Text, useWindowDimensions, View } from "react-native";
import {
  cardNumbers, flatDecks, freeNumber, hidesAll, mediaName, mediaRefs, parseTags, rectMask, setHideAll,
  type Box, type Card, type Mask, type MovedCards, type NewPicture, type OcclusionNote,
} from "../../app/src/engine";
import { cardCount } from "../../app/src/shell/blank-words";
import { movedText } from "../../app/src/shell/card-actions";
import { failedLine } from "../../app/src/shell/failed";
import { openField, saveField } from "../../app/src/shell/field-text";
import { inside, type Item } from "../../app/src/shell/occlusion-boxes";
import { NOT_A_PICTURE, NotAPicture, PICTURE_FAILED } from "../../app/src/shell/picture-rules";
import { CardActions, useDelete, useOffer, usePause, useStartAgain } from "./card-more";
import { dataUrl } from "./data-url";
import { DeckField, DeckList } from "./deck-picker";
import { useEngine } from "./engine-context";
import { Check, Field, TagsField } from "./field";
import { BoxPicture } from "./occlusion-boxes";
import { NoCamera, pickPictures, preparePicture, type Source } from "./picture";
import { ReadOnlyCard } from "./read-only-card";
import { Sheet, useCramped } from "./sheet";
import { font, useTheme } from "./theme";
import { useToast } from "./toast";
import { ButtonRow, Pill, Quiet } from "./ui";

// The editor of a picture card (app/src/shell/occlusion-editor.tsx, ADR 0009).

/** What "Add card" hands on: its deck and what was typed or added there. */
export type HideStart = { startDeck: number; header: string; extra: string; tags: string; picture?: NewPicture & { url: string } };

type Picked = NewPicture & { url: string };
type Props = { card?: Card; onClose: () => void; onRestored?: () => void } & Partial<HideStart>;

/** The stored boxes, words and picture of a card, read before the editor opens. */
export function OcclusionEditor(props: Props) {
  const { engine } = useEngine();
  const toast = useToast();
  /** `uri`: null when the phone cannot draw the picture. */
  const [read, setRead] = useState<{ note: OcclusionNote; uri: string | null } | null>(null);
  const card = props.card;
  useEffect(() => {
    if (!card || !engine) return;
    let live = true;
    const load = async () => {
      const note = await engine.occlusionNote(card.id);
      if (!note) return props.onClose();
      const name = mediaRefs(note.image).images[0];
      const file = name ? (await engine.media([mediaName(name)])).get(mediaName(name)) : undefined;
      if (live) setRead({ note, uri: file && file.type !== "image/svg+xml" ? dataUrl(file) : null });
    };
    load().catch((e) => {
      console.error(e);
      toast(failedLine(e, "banki couldn't read the card."));
      props.onClose();
    });
    return () => void (live = false);
  }, [card?.id, engine]);
  if (!card) return <Boxes {...props} note={null} stored={null} />;
  if (!read) return null;
  if (!read.uri) return <ReadOnlyCard card={card} onClose={props.onClose} onRestored={props.onRestored} />;
  return <Boxes {...props} note={read.note} stored={read.uri} />;
}

function Boxes({ card, onClose, onRestored, startDeck, header: typedHeader = "", extra: typedExtra = "", tags: typedTags = "", picture: given, note, stored }: Props & { note: OcclusionNote | null; stored: string | null }) {
  const { c, s } = useTheme();
  const { engine, change, decks } = useEngine();
  const toast = useToast();
  const offer = useOffer();
  const cramped = useCramped();
  const flat = flatDecks(decks);
  const [opened] = useState(() => ({ header: openField(note?.header ?? ""), extra: openField(note?.extra ?? ""), hideAll: note ? hidesAll(note.masks) : true }));
  const [header, setHeader] = useState(note ? opened.header.text : typedHeader);
  const [extra, setExtra] = useState(note ? opened.extra.text : typedExtra);
  const [hideAll, setAll] = useState(opened.hideAll);
  // "Save and add another" keeps the tags for the next picture.
  const [openedTags, setOpenedTags] = useState(() => card?.tags.join(" ") ?? typedTags);
  const [tagText, setTagText] = useState(openedTags);
  const tagsChanged = parseTags(tagText).join(" ") !== openedTags;
  const nextKey = useRef(0);
  const item = (mask: Mask): Item => ({ key: nextKey.current++, mask });
  const [items, setItems] = useState<Item[]>(() => (note?.masks ?? []).map(item));
  /** The boxes as they were before each change, for Undo. */
  const [history, setHistory] = useState<Item[][]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [picked, setPicked] = useState<Picked | null>(given && !given.url.startsWith("data:image/svg") ? given : null);
  const [refused, setRefused] = useState(false);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const picking = useRef(false);
  const home = card?.deckId ?? startDeck!;
  const [target, setTarget] = useState(home);

  const uri = stored ?? picked?.url ?? null;
  const masks = items.map((i) => i.mask);
  const boxes = cardNumbers(masks).length;
  const changed = history.length > 0 && items !== history[0];
  const dirty = changed || tagsChanged || header !== (note ? opened.header.text : typedHeader) || extra !== (note ? opened.extra.text : typedExtra)
    || hideAll !== opened.hideAll || (card ? target !== home : picked !== null);

  // The picture takes the width of the sheet, and at most half the window's height.
  const window = useWindowDimensions();
  const [natural, setNatural] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (uri) Image.getSize(uri, (w, h) => setNatural({ uri, width: w, height: h }), (e) => console.error(e));
  }, [uri]);
  const ratio = natural && natural.uri === uri ? natural.width / natural.height : 0;
  const shown = ratio > 0 && width > 0 ? { width: Math.min(width, window.height * 0.5 * ratio), height: Math.min(width / ratio, window.height * 0.5) } : null;

  const choose = async (source: Source) => {
    if (picking.current) return;
    picking.current = true;
    setRefused(false);
    setBusy(true);
    try {
      const [file] = await pickPictures(source);
      if (file) {
        const { bytes, ext } = await preparePicture(file);
        // An SVG picture cannot be drawn on a phone.
        if (ext === "svg") throw new NotAPicture();
        const name = await engine!.pictureName(bytes, ext);
        setPicked({ name, bytes, url: dataUrl({ bytes, type: `image/${ext === "jpg" ? "jpeg" : ext}` }) });
        setItems([]);
        setHistory([]);
        setSelected(null);
      }
    } catch (e) {
      if (e instanceof NotAPicture) setRefused(true);
      else {
        console.error(e);
        toast(e instanceof NoCamera ? "Allow banki to use the camera in the phone's settings." : failedLine(e, PICTURE_FAILED));
      }
    } finally {
      picking.current = false;
      setBusy(false);
    }
  };

  /** Every change of the boxes goes through here, so Undo can take it back. */
  const update = (next: Item[], before = items) => {
    setHistory((h) => [...h, before]);
    setItems(next);
  };
  const undo = () => {
    const last = history.at(-1);
    if (!last) return;
    setItems(last);
    setHistory((h) => h.slice(0, -1));
    setSelected(null);
  };
  /** A number that no box has, and that no box of the stored card has: a new box never takes over a card. */
  const add = (frame: Box) => {
    const made = item(rectMask(freeNumber([...(note?.masks ?? []), ...masks].flatMap((m) => m.numbers)), inside(frame), hideAll));
    update([...items, made]);
    setSelected(made.key);
  };
  const remove = () => {
    update(items.filter((i) => i.key !== selected));
    setSelected(null);
  };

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

  /** A field as it is stored, or undefined when you did not change it. */
  const written = (side: "header" | "extra", text: string) =>
    text === opened[side].text ? undefined : saveField(text, opened[side].formatted, opened[side].before, opened[side].after);

  const save = async (another: boolean) => {
    if (busy || !uri || !engine) return;
    if (boxes === 0) return setTried(true);
    setBusy(true);
    // Boxes of a stored card keep their own marks unless you changed the choice.
    const next = !card || hideAll !== opened.hideAll ? setHideAll(masks, hideAll) : masks;
    try {
      if (card) {
        const done = await change((e) => e.editOcclusion(card.id, { masks: next, header: written("header", header), extra: written("extra", extra), ...(tagsChanged && { tags: parseTags(tagText) }) }));
        // The deck after the boxes: a card that leaves the deck closes this editor.
        const stays = next.some((m) => m.numbers.includes(card.occlusion ? cardNumbers(note!.masks)[card.occlusion.place - 1]! : 0));
        const moved: MovedCards | undefined = target !== home && stays ? await change((e) => e.moveCards([card.id], target)) : undefined;
        if (done.removed > 0) offer(done.removed === 1 ? "Box removed, with its card." : `${done.removed} boxes removed, with their cards.`, done.undo, "banki couldn't bring the card back.", onRestored);
        else if (moved) offer(movedText(flat, target, moved.ids.length), moved.undo, "banki couldn't move the card back.");
        else toast("Card saved.");
      } else {
        const made = await change((e) => e.addOcclusion(target, { image: picked!.name, masks: next, header: saveField(header, false), extra: saveField(extra, false), tags: parseTags(tagText) }, [{ name: picked!.name, bytes: picked!.bytes }]));
        toast(`${cardCount(made.length)} saved.`);
      }
    } catch (e) {
      console.error(e);
      toast(failedLine(e, "banki couldn't save the card."));
      setBusy(false);
      return;
    }
    setBusy(false);
    if (another && !card) {
      setPicked(null);
      setItems([]);
      setHistory([]);
      setSelected(null);
      setHeader("");
      setExtra("");
      setOpenedTags(parseTags(tagText).join(" "));
      setTried(false);
    } else onClose();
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
  const another = !card && <Pill primary={false} label="Save and add another" disabled={!uri || busy} onPress={() => void save(true)} />;
  const footer = (
    <>
      {!cramped && another}
      <ButtonRow>
        <Pill primary={false} label="Cancel" onPress={close} style={{ flex: 1 }} />
        <Pill label="Save" disabled={!uri || busy} onPress={() => void save(false)} style={{ flex: 1 }} />
      </ButtonRow>
    </>
  );
  const quietText = { fontFamily: font.ui, fontSize: s.textSm, color: c.textMuted } as const;
  const error = { fontFamily: font.ui, fontSize: s.textSm, color: c.dangerText } as const;
  return (
    <Sheet open title={card ? "Edit card" : "Hide parts of a picture"} onClose={close} footer={footer}>
      <DeckField decks={flat} value={target} onPress={() => setChoosing(true)} />
      {!uri ? (
        <View style={{ gap: s.space3 }}>
          <Pill primary={false} label="Choose a picture" disabled={busy} onPress={() => void choose("library")} />
          <Pill primary={false} label="Take a picture" disabled={busy} onPress={() => void choose("camera")} />
        </View>
      ) : (
        <>
          <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
            {shown && <BoxPicture uri={uri} size={shown} items={items} selected={selected} onSelect={setSelected} onMove={setItems} onDraw={add} onDone={(before) => setHistory((h) => [...h, before])} />}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s.space2 }}>
            <Quiet label="Add box" onPress={() => add({ left: 0.4, top: 0.4, width: 0.2, height: 0.2 })} style={{ paddingHorizontal: s.space4 }} />
            <Quiet label="Remove box" disabled={selected === null} onPress={remove} style={{ paddingHorizontal: s.space4 }} />
            <Quiet label="Undo" disabled={history.length === 0} onPress={undo} style={{ paddingHorizontal: s.space4 }} />
          </View>
          {tried && boxes === 0 ? <Text accessibilityRole="alert" style={error}>Draw at least one box.</Text> : <Text style={quietText}>{boxes === 0 ? "Draw a box over each part to hide." : `${cardCount(boxes)}, one for each box.`}</Text>}
        </>
      )}
      {refused && <Text accessibilityRole="alert" style={error}>{NOT_A_PICTURE}</Text>}
      {uri && (
        <>
          <Check label="Hide the other boxes too" checked={hideAll} onChange={setAll} />
          {note?.header !== null && <Field label="Title above the picture" multiline value={header} onChangeText={setHeader} />}
          {note?.extra !== null && <Field label="Note on the answer" multiline value={extra} onChangeText={setExtra} />}
          <TagsField value={tagText} onChange={setTagText} />
        </>
      )}
      {cramped && another}
      {card && <CardActions card={card} pause={pause} restart={restart} remove={deleting} />}
    </Sheet>
  );
}
