/*
 * The editor of a picture card: "Hide parts of a picture" from Add card, and the boxes of a card that is here
 * (ADR 0009). It draws rectangles; ellipses and polygons of an imported card can be moved, sized and removed.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Button as RACButton, Checkbox, FileTrigger, Label, TextArea, TextField } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import {
  cardNumbers, frameOf, freeNumber, hidesAll, parseTags, placeMask, rectMask, setHideAll,
  type Box, type Card, type Mask, type NewPicture, type OcclusionNote,
} from "../engine";
import { CardContent } from "./CardContent";
import { movedText } from "./card-actions";
import { DeckSelect } from "./deck-picker";
import { CardHistory, StartAgainButton, useStartAgain } from "./card-history";
import { EDITOR_KEYS, PauseButton, StarButton, useDelete, usePause, useStarCard, type EditorProps } from "./editor";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { openField, saveField } from "./field-text";
import { cardCount } from "./format";
import { IconCheck, IconPicture } from "./icons";
import { defineKeys, useKeys } from "./keys";
import { useNoDrop } from "./media";
import { PictureFrame, ShapeArea, ShapeMark, ShapeText, type Size } from "./occlusion-picture";
import { NotAPicture, preparePicture } from "./picture";
import { NOT_A_PICTURE } from "./pictures-field";
import { Sheet } from "./Sheet";
import { TagsField } from "./tags-field";
import { objectUrl } from "./sound";
import { isSoundFile } from "./sounds-field";
import "./card.css";
import "./occlusion-editor.css";

export const PICTURE_KEYS = defineKeys("Hide parts of a picture", [["Ctrl+z", ["Ctrl+Z", "Undo a box change"]]], [
  ["Arrows", "Move the box"],
  ["Shift+Arrows", "Size the box"],
  ["Del", "Remove the box"],
]);

/** What "Add card" hands on: its deck and what was typed or added there. */
export type HideStart = { startDeck: number; header: string; extra: string; tags: string; picture?: NewPicture };

/** One step of the arrow keys, and the smallest side of a box, as parts of the picture. */
const STEP = 0.01;
const SMALLEST = 0.02;

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);
const inside = ({ left, top, width, height }: Box): Box => {
  const [w, h] = [clamp(width, SMALLEST, 1), clamp(height, SMALLEST, 1)];
  return { left: clamp(left, 0, 1 - w), top: clamp(top, 0, 1 - h), width: w, height: h };
};
/** The frame between two points of the picture. */
const between = (a: [number, number], b: [number, number]): Box => ({ left: Math.min(a[0], b[0]), top: Math.min(a[1], b[1]), width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]) });

type Picked = NewPicture & { url: string };
type Item = { key: number; mask: Mask };
type Drag = { from: [number, number] } & ({ draw: true } | { key: number; frame: Box; before: Item[] });

/** The stored boxes and words of a card, read before the editor opens. */
export function OcclusionEditor(props: EditorProps & Partial<HideStart>) {
  const { engine } = useEngine();
  const [note, setNote] = useState<OcclusionNote | null>(null);
  const card = props.card;
  useEffect(() => {
    if (!card || !engine) return;
    engine.occlusionNote(card.id).then((n) => (n ? setNote(n) : props.onClose()), (e) => {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't read the card."));
      props.onClose();
    });
  }, [card?.id, engine]);
  if (card && !note) return null;
  return <Boxes {...props} note={note} />;
}

function Boxes({ deckId, card, onClose, startDeck, header: typedHeader = "", extra: typedExtra = "", tags: typedTags = "", picture: given, note }: EditorProps & Partial<HideStart> & { note: OcclusionNote | null }) {
  const { flat, engine, change } = useEngine();
  const [opened] = useState(() => ({
    header: openField(note?.header ?? ""),
    extra: openField(note?.extra ?? ""),
    hideAll: note ? hidesAll(note.masks) : true,
  }));
  const [header, setHeader] = useState(note ? opened.header.text : typedHeader);
  const [extra, setExtra] = useState(note ? opened.extra.text : typedExtra);
  const [hideAll, setAll] = useState(opened.hideAll);
  // "Save and add another" keeps the tags for the next picture.
  const [openedTags, setOpenedTags] = useState(() => card?.tags.join(" ") ?? typedTags);
  const [tagText, setTagText] = useState(openedTags);
  const tagsChanged = parseTags(tagText).join(" ") !== openedTags;
  const star = useStarCard(card);
  const nextKey = useRef(0);
  const item = (mask: Mask): Item => ({ key: nextKey.current++, mask });
  const [items, setItems] = useState<Item[]>(() => (note?.masks ?? []).map(item));
  /** The boxes as they were before each change, for Undo. */
  const [history, setHistory] = useState<Item[][]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<Box | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [refused, setRefused] = useState(false);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const home = card?.deckId ?? startDeck ?? deckId;
  const [target, setTarget] = useState(home);
  const drag = useRef<Drag | null>(null);
  const focusKey = useRef<number | null>(null);

  const noDrop = useNoDrop();
  const hasPicture = note !== null || picked !== null;
  const masks = items.map((i) => i.mask);
  const boxes = cardNumbers(masks).length;
  const changed = history.length > 0 && items !== history[0];
  const dirty = changed || tagsChanged || header !== (note ? opened.header.text : typedHeader) || extra !== (note ? opened.extra.text : typedExtra)
    || hideAll !== opened.hideAll || (card ? target !== home : picked !== null);

  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const use = async (file: Blob) => {
    setRefused(false);
    try {
      const { bytes, ext } = await preparePicture(file);
      const name = await engine!.pictureName(bytes, ext);
      const url = objectUrl({ bytes, type: ext === "svg" ? "image/svg+xml" : `image/${ext}` });
      urls.current.push(url);
      setPicked({ name, bytes, url });
      setItems([]);
      setHistory([]);
      setSelected(null);
    } catch (e) {
      if (e instanceof NotAPicture) setRefused(true);
      else {
        console.error(e);
        toast.error(failedLine(e, "banki couldn't add the picture."));
      }
    }
  };
  useEffect(() => {
    if (given) void use(new Blob([given.bytes as Uint8Array<ArrayBuffer>]));
  }, []);

  // A new picture can come from a paste or a drop anywhere on the sheet. A drop is never an import.
  const take = useRef<(files: File[]) => void>(() => {});
  take.current = (files) => {
    // A sound beside a picture is left out. A sound alone is refused, as any file that is not a picture.
    const file = files.find((f) => !isSoundFile(f)) ?? files[0];
    if (!note && !asking && !busy && file) void use(file);
  };
  useEffect(() => {
    const files = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const over = (e: DragEvent) => files(e) && e.preventDefault();
    const dropped = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      take.current([...e.dataTransfer!.files]);
    };
    const pasted = (e: ClipboardEvent) => {
      const list = [...(e.clipboardData?.files ?? [])];
      if (list.length === 0 || e.clipboardData!.getData("text/plain") !== "") return;
      e.preventDefault();
      take.current(list);
    };
    window.addEventListener("dragover", over, true);
    window.addEventListener("drop", dropped, true);
    window.addEventListener("paste", pasted, true);
    return () => {
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("drop", dropped, true);
      window.removeEventListener("paste", pasted, true);
    };
  }, []);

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
  const newNumber = () => freeNumber([...(note?.masks ?? []), ...masks].flatMap((m) => m.numbers));
  const add = (frame: Box) => {
    const made = item(rectMask(newNumber(), inside(frame), hideAll));
    update([...items, made]);
    setSelected(made.key);
    focusKey.current = made.key;
  };
  const place = (key: number, frame: Box, list = items) => list.map((i) => (i.key === key ? { key, mask: placeMask(i.mask, inside(frame)) } : i));
  const addButton = useRef<HTMLButtonElement>(null);
  /** The focus goes to the box beside it, so the keys go on working. Else the sheet would put it on its first control. */
  const remove = (key: number) => {
    const drawn = items.filter((i) => i.mask.shape && i.mask.shape.kind !== "text");
    const at = drawn.findIndex((i) => i.key === key);
    const beside = drawn[at + 1] ?? drawn[at - 1];
    update(items.filter((i) => i.key !== key));
    setSelected(beside?.key ?? null);
    if (beside) focusKey.current = beside.key;
    else addButton.current?.focus();
  };

  const point = (e: PointerEvent<Element>): [number, number] => {
    const box = e.currentTarget.closest("svg")!.getBoundingClientRect();
    return [clamp((e.clientX - box.left) / box.width, 0, 1), clamp((e.clientY - box.top) / box.height, 0, 1)];
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const key = (e.target as Element).closest<SVGElement>("[data-box]")?.dataset.box;
    const found = items.find((i) => String(i.key) === key);
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelected(found?.key ?? null);
    drag.current = found ? { from: point(e), key: found.key, frame: frameOf(found.mask.shape!), before: items } : { from: point(e), draw: true };
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const now = drag.current;
    if (!now) return;
    const to = point(e);
    if ("draw" in now) return setDraft(between(now.from, to));
    const [dx, dy] = [to[0] - now.from[0], to[1] - now.from[1]];
    // A press that does not travel only selects.
    if (dx !== 0 || dy !== 0) setItems(place(now.key, { ...now.frame, left: now.frame.left + dx, top: now.frame.top + dy }, now.before));
  };
  const up = (e: PointerEvent<SVGSVGElement>) => {
    const now = drag.current;
    drag.current = null;
    setDraft(null);
    if (!now) return;
    if ("draw" in now) {
      const frame = between(now.from, point(e));
      if (frame.width >= SMALLEST || frame.height >= SMALLEST) add(frame);
    } else if (items !== now.before) setHistory((h) => [...h, now.before]);
  };

  const onBoxKey = (key: number, mask: Mask) => (e: KeyboardEvent) => {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      return remove(key);
    }
    const step = ARROWS[e.key];
    if (!step) return;
    e.preventDefault();
    const frame = frameOf(mask.shape!);
    const [dx, dy] = [step[0] * STEP, step[1] * STEP];
    update(place(key, e.shiftKey ? { ...frame, width: frame.width + dx, height: frame.height + dy } : { ...frame, left: frame.left + dx, top: frame.top + dy }));
  };

  const pause = usePause(card, () => {
    if (!dirty) onClose();
  });
  const restart = useStartAgain(card, () => {
    if (!dirty) onClose();
  });
  const deleting = useDelete(card, onClose);
  const close = () => {
    if (asking) setAsking(false);
    else if (dirty) setAsking(true);
    else onClose();
  };

  /** A field as it is stored, or undefined when you did not change it. */
  const written = (side: "header" | "extra", text: string) =>
    text === opened[side].text ? undefined : saveField(text, opened[side].formatted, opened[side].before, opened[side].after);

  const said = (e: unknown, line: string) => {
    console.error(e);
    toast.error(failedLine(e, line));
  };
  const offer = (text: string, undo: () => Promise<unknown>, line: string) =>
    toast(text, { action: { label: "Undo", onClick: () => void change(() => undo()).catch((e) => said(e, line)) } });

  const save = async (another: boolean) => {
    if (busy || asking || !hasPicture || !engine) return;
    if (boxes === 0) return setTried(true);
    setBusy(true);
    // Boxes of a stored card keep their own marks unless you changed the choice.
    const next = !card || hideAll !== opened.hideAll ? setHideAll(masks, hideAll) : masks;
    try {
      if (card) {
        const done = await change((e) => e.editOcclusion(card.id, { masks: next, header: written("header", header), extra: written("extra", extra), ...(tagsChanged && { tags: parseTags(tagText) }) }));
        // The deck after the boxes: a card that leaves the deck closes this editor.
        const stays = next.some((m) => m.numbers.includes(card.occlusion ? cardNumbers(note!.masks)[card.occlusion.place - 1] : 0));
        const moved = target !== home && stays ? await change((e) => e.moveCards([card.id], target)) : undefined;
        if (done.removed > 0) offer(done.removed === 1 ? "Box removed, with its card." : `${done.removed} boxes removed, with their cards.`, done.undo, "banki couldn't bring the card back.");
        else if (moved) offer(movedText(flat, target, moved.ids.length), moved.undo, "banki couldn't move the card back.");
        else toast("Card saved.");
      } else {
        const made = await change((e) => e.addOcclusion(target, { image: picked!.name, masks: next, header: saveField(header, false), extra: saveField(extra, false), tags: parseTags(tagText) }, [{ name: picked!.name, bytes: picked!.bytes }]));
        toast(`${cardCount(made.length)} saved.`);
      }
    } catch (e) {
      said(e, "banki couldn't save the card.");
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

  useKeys(
    PICTURE_KEYS,
    {
      "Ctrl+z": (e) => {
        // In a text field, Ctrl+Z takes back your typing.
        if ((e.target as Element).closest("textarea, input")) return;
        e.preventDefault();
        undo();
      },
    },
    { inDialog: true },
  );
  useKeys(
    EDITOR_KEYS,
    {
      "Ctrl+Enter": (e) => { e.preventDefault(); void save(false); },
      "Ctrl+Shift+Enter": (e) => { e.preventDefault(); void save(true); },
    },
    { inDialog: true },
  );

  if (asking) {
    return (
      <Sheet isOpen title="Discard this card?" onClose={close}>
        <div key="ask" className="bk-dialog-actions">
          <Button autoFocus onPress={() => setAsking(false)}>Keep editing</Button>
          <Button variant="danger" onPress={onClose}>Discard</Button>
        </div>
      </Sheet>
    );
  }

  const shapes = (size: Size) => (
    <>
      {items.map(({ key, mask: { shape, numbers } }) => {
        if (!shape) return null;
        if (shape.kind === "text") return <ShapeText key={key} shape={shape} size={size} />;
        const label = numbers.join(", ");
        return (
          <g
            key={key}
            data-box={key}
            className={`bk-occ-box${selected === key ? " is-selected" : ""}`}
            tabIndex={0}
            role="button"
            aria-label={`Box ${label}`}
            aria-pressed={selected === key}
            ref={(el) => {
              if (el && focusKey.current === key) {
                focusKey.current = null;
                el.focus({ preventScroll: true });
              }
            }}
            onFocus={() => setSelected(key)}
            onKeyDown={onBoxKey(key, items.find((i) => i.key === key)!.mask)}
          >
            <ShapeArea className="bk-occ-mask" shape={shape} size={size} />
            <ShapeMark shape={shape} size={size}>{label}</ShapeMark>
          </g>
        );
      })}
      {draft && <rect className="bk-occ-draft" x={draft.left * size.width} y={draft.top * size.height} width={draft.width * size.width} height={draft.height * size.height} />}
    </>
  );

  const field = (label: string, value: string, set: (v: string) => void) => (
    <TextField className="bk-field" value={value} onChange={set}>
      <Label>{label}</Label>
      <TextArea rows={1} />
    </TextField>
  );

  return (
    <Sheet isOpen title={card ? "Edit card" : "Hide parts of a picture"} onClose={close}>
      <div className="bk-form">
        <DeckSelect decks={flat} value={target} onChange={setTarget} />
        {!hasPicture ? (
          <div className="bk-occ-empty">
            <FileTrigger acceptedFileTypes={["image/*"]} onSelect={(files) => files && take.current([...files])}>
              <Button variant="secondary"><IconPicture />Choose a picture</Button>
            </FileTrigger>
            <p className="bk-note">{noDrop ? "Or paste one." : "Or paste one, or drop it here."}</p>
          </div>
        ) : (
          <>
            {/* The drawer on a phone must not take a drag on the picture as a swipe to close. */}
            <div className="bk-occ-stage" data-vaul-no-drag="" data-uicheck-user>
              <PictureFrame
                image={note ? <CardContent html={note.image} /> : <img src={picked!.url} alt="Picture" />}
                role="group"
                aria-label="Boxes on the picture"
                onPointerDown={down}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={() => { drag.current = null; setDraft(null); }}
              >
                {shapes}
              </PictureFrame>
            </div>
            <div className="bk-occ-tools">
              <Button ref={addButton} variant="quiet" size="sm" onPress={() => add({ left: 0.4, top: 0.4, width: 0.2, height: 0.2 })}>Add box</Button>
              <Button variant="quiet" size="sm" isDisabled={selected === null} onPress={() => remove(selected!)}>Remove box</Button>
              <Button variant="quiet" size="sm" isDisabled={history.length === 0} onPress={undo}>Undo</Button>
            </div>
            {tried && boxes === 0 ? <p className="bk-err" role="alert">Draw at least one box.</p> : <p className="bk-note">{boxes === 0 ? "Draw a box over each part to hide." : `${cardCount(boxes)}, one for each box.`}</p>}
          </>
        )}
        {refused && <p className="bk-err" role="alert">{NOT_A_PICTURE}</p>}
        {hasPicture && (
          <>
            <Checkbox className="bk-check bk-check-line" isSelected={hideAll} onChange={setAll}>
              {({ isSelected }) => (
                <>
                  <span className="bk-check-box">{isSelected && <IconCheck />}</span>
                  Hide the other boxes too
                </>
              )}
            </Checkbox>
            {note?.header !== null && field("Title above the picture", header, setHeader)}
            {note?.extra !== null && field("Note on the answer", extra, setExtra)}
            <TagsField value={tagText} onChange={setTagText} />
          </>
        )}
        <div className="bk-dialog-actions bk-editor-actions">
          <Button variant="secondary" onPress={close}>Cancel</Button>
          {!card && <Button variant="secondary" isDisabled={!hasPicture || busy} onPress={() => void save(true)}>Save and add another</Button>}
          <Button isDisabled={!hasPicture || busy} onPress={() => void save(false)}>Save</Button>
        </div>
        {card && (
          <div className="bk-editor-more">
            <StarButton {...star} />
            <PauseButton {...pause} />
            <CardHistory cardId={card.id} />
            <StartAgainButton {...restart} />
            <RACButton className="bk-textaction is-danger" isDisabled={busy || deleting.busy} onPress={() => void deleting.remove()}>Delete card</RACButton>
          </div>
        )}
      </div>
    </Sheet>
  );
}
