import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type ComponentProps, type FocusEvent, type RefObject } from "react";
import { Button as RACButton, Checkbox, Label, TextArea, TextField } from "react-aria-components";
import { toast } from "sonner";
import { AlreadyHere } from "./already-here";
import { go, replace } from "./route";
import { Button } from "../components/Button";
import { canEdit, parseTags, type Card, type MovedCards } from "../engine";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { FORMATTED_LINE, nextNote } from "./editor-words";
import { movedText } from "./card-actions";
import { DeckSelect } from "./deck-picker";
import { nextReview } from "./format";
import { IconCheck, IconPicture } from "./icons";
import { defineKeys, useKeys } from "./keys";
import { CardContent } from "./CardContent";
import { openField, saveField } from "./field-text";
import { OcclusionEditor, type HideStart } from "./occlusion-editor";
import { openPictures, PictureButton, Pictures, NOT_A_PICTURE, usePictures, type EditedPicture, type Side } from "./pictures-field";
import { isSoundFile, SoundButton, Sounds, useSounds } from "./sounds-field";
import { Sheet } from "./Sheet";
import { useStar } from "./star";
import { TagsField } from "./tags-field";

export const EDITOR_KEYS = defineKeys(
  "Card editor",
  [["Ctrl+Enter", ["Ctrl+Enter", "Save"]], ["Ctrl+Shift+Enter", ["Ctrl+Shift+Enter", "Save and add another"]]],
  [["Tab", "Next field"], ["Esc", "Close"]],
);

export type EditorProps = { deckId: number; card?: Card; onClose: () => void };

/** A side banki cannot write back to one field: its text as the card shows it, and why there is no text box. */
function FixedSide({ label, html }: { label: string; html: string }) {
  return (
    <div className="bk-field">
      <span className="bk-label">{label}</span>
      <div className="bk-readonly" data-uicheck-user>
        <CardContent className="bk-ro-back" html={html} />
      </div>
      <p className="bk-note">banki can't edit this side yet.</p>
    </div>
  );
}

/** Add a card (no `card`) or edit one. A card banki cannot edit opens read-only. `onClose` leaves the editor. */
export function CardEditor(props: EditorProps) {
  // Set when "Add card" turned into "Hide parts of a picture": what was typed goes along.
  const [hiding, setHiding] = useState<HideStart | null>(null);
  if (props.card?.kind === "occlusion" || hiding) return <OcclusionEditor {...props} {...hiding} />;
  return props.card && !canEdit(props.card) ? <ReadOnlyCard card={props.card} onClose={props.onClose} /> : <CardForm {...props} onHide={setHiding} />;
}

/** Delete card, with a toast that brings it back. Also used by the picture editor. */
export function useDelete(card: Card | undefined, onClose: () => void) {
  const { change } = useEngine();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (!card || busy) return;
    setBusy(true);
    try {
      const deleted = await change((e) => e.deleteCard(card.id));
      onClose();
      toast("Card deleted.", {
        action: {
          label: "Undo",
          onClick: () => change(() => deleted.undo()).catch((e) => {
            console.error(e);
            toast.error(failedLine(e, "banki couldn't bring the card back."));
          }),
        },
      });
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't delete the card."));
      setBusy(false);
    }
  };
  return { busy, remove };
}

/**
 * Pause card / Unpause card, with a toast that can take it back. `after` runs once the card is changed.
 * It keeps its own `paused`, because the card it was given may be an older copy (a review run's).
 */
export function usePause(card: Card | undefined, after: () => void) {
  const { change } = useEngine();
  const [paused, setPaused] = useState(card?.paused ?? false);
  const [busy, setBusy] = useState(false);
  const set = async (to: boolean) => {
    await change((e) => e.setPaused([card!.id], to));
    setPaused(to);
  };
  const failed = (to: boolean) => (e: unknown) => {
    console.error(e);
    toast.error(failedLine(e, `banki couldn't ${to ? "pause" : "unpause"} the card.`));
  };
  const toggle = async () => {
    if (!card || busy) return;
    const to = !paused;
    setBusy(true);
    try {
      await set(to);
      toast(to ? "Card paused." : "Card unpaused.", { action: { label: "Undo", onClick: () => void set(!to).catch(failed(!to)) } });
      after();
    } catch (e) {
      failed(to)(e);
    }
    setBusy(false);
  };
  return { paused, busy, toggle };
}

export function PauseButton({ paused, busy, toggle }: ReturnType<typeof usePause>) {
  return <RACButton className="bk-textaction" isDisabled={busy} onPress={() => void toggle()}>{paused ? "Unpause card" : "Pause card"}</RACButton>;
}

/** Star card / Unstar card. It keeps its own `starred`, as `usePause` does: the card may be an older copy. */
export function useStarCard(card: Card | undefined) {
  const { engine } = useEngine();
  const [starred, setStarred] = useState(card?.starred ?? false);
  const star = useStar(async () => {
    const now = card && (await engine?.getCard(card.id));
    if (now) setStarred(now.starred);
  });
  return { starred, toggle: () => void (card && star([card.id], !starred)) };
}

export function StarButton({ starred, toggle }: ReturnType<typeof useStarCard>) {
  return <RACButton className="bk-textaction" onPress={toggle}>{starred ? "Unstar card" : "Star card"}</RACButton>;
}

/** A card banki cannot edit: its text, no fields, no keys, one line why. */
function ReadOnlyCard({ card, onClose }: { card: Card; onClose: () => void }) {
  const pause = usePause(card, onClose);
  const star = useStarCard(card);
  const { flat, change } = useEngine();
  const [savedTags, setSavedTags] = useState(card.tags.join(" "));
  const [tags, setTags] = useState(savedTags);
  const tagsChanged = parseTags(tags).join(" ") !== savedTags;
  const saveTags = async () => {
    try {
      const saved = await change((e) => e.editCard(card.id, { tags: parseTags(tags) }));
      setSavedTags(saved.tags.join(" "));
      setTags(saved.tags.join(" "));
      toast("Card saved.");
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't save the card."));
    }
  };
  const [deckId, setDeckId] = useState(card.deckId);
  // There is no Save here, so a new deck moves the card at once.
  const move = async (to: number) => {
    if (to === deckId) return;
    try {
      const from = deckId;
      const moved = await change((e) => e.moveCards([card.id], to));
      setDeckId(to);
      toast(movedText(flat, to, moved.ids.length), {
        action: {
          label: "Undo",
          onClick: () => void change(() => moved.undo()).then(() => setDeckId(from), (e) => {
            console.error(e);
            toast.error(failedLine(e, "banki couldn't move the card back."));
          }),
        },
      });
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't move the card."));
    }
  };
  return (
    <Sheet isOpen title="Card" onClose={onClose}>
      <div className="bk-form">
        <DeckSelect decks={flat} value={deckId} onChange={(to) => void move(to)} />
        <div className="bk-readonly" data-uicheck-user>
          <CardContent className="bk-ro-front" html={card.front} />
          {card.back !== "" && <CardContent className="bk-ro-back" html={card.back} />}
        </div>
        <p className="bk-note">{card.kind === "cloze" ? "banki can't edit cloze cards yet." : "banki can't edit this card type yet."}</p>
        <div onKeyDown={(e) => { if (e.key === "Enter" && tagsChanged) void saveTags(); }}>
          <TagsField value={tags} onChange={setTags} />
        </div>
        <div className="bk-dialog-actions">
          {tagsChanged && <Button variant="secondary" onPress={() => void saveTags()}>Save tags</Button>}
          <Button onPress={onClose}>Close</Button>
        </div>
        <div className="bk-editor-more"><StarButton {...star} /><PauseButton {...pause} /></div>
      </div>
    </Sheet>
  );
}

/** A text area as tall as its text, so every line you type is in view. */
function GrowingArea({ inputRef, ...props }: ComponentProps<typeof TextArea> & { inputRef?: RefObject<HTMLTextAreaElement | null> }) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? own;
  useLayoutEffect(() => {
    const area = ref.current;
    if (!area) return;
    const fit = () => {
      area.style.height = "auto";
      area.style.height = `${area.scrollHeight}px`;
    };
    fit();
    // The field gets its value after this runs, and each keystroke changes it.
    const frame = requestAnimationFrame(fit);
    area.addEventListener("input", fit);
    // A phone that is turned, or a larger text size, breaks the lines in other places.
    const seen = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fit);
    seen?.observe(area.closest(".bk-field") ?? area);
    return () => {
      seen?.disconnect();
      cancelAnimationFrame(frame);
      area.removeEventListener("input", fit);
    };
  });
  return <TextArea ref={ref} {...props} />;
}

/** A field with formatting as the card shows it, under its source. It follows what you type, and it loads no more than the card does. */
function AsShown({ label, source }: { label: string; source: string }) {
  if (source.trim() === "") return null;
  return (
    <div className="bk-readonly bk-shows" role="group" aria-label={`${label} as the card shows it`} data-uicheck-user>
      <CardContent className="bk-ro-back" html={source} silent />
    </div>
  );
}

const isSound = (p: EditedPicture) => p.tag.startsWith("[sound:");

function CardForm({ deckId, card, onClose, onHide }: EditorProps & { onHide: (start: HideStart) => void }) {
  const { flat, engine, change } = useEngine();
  // The stored field of each side. A new card has two empty ones.
  const editable = card?.editable ?? { front: "", back: "" };
  const fixed = { front: editable.front === null, back: editable.back === null };
  // What the card holds when it opens. Only a field you changed is written back.
  const [opened] = useState(() => ({ front: openField(editable.front ?? ""), back: openField(editable.back ?? "") }));
  const [front, setFront] = useState(opened.front.text);
  const [back, setBack] = useState(opened.back.text);
  // The pictures of each side, apart from the text.
  const [pictures, setPictures] = useState<Record<Side, EditedPicture[]>>(() => ({ front: openPictures(opened.front), back: openPictures(opened.back) }));
  const addFile = (side: Side, picture: EditedPicture) => setPictures((p) => ({ ...p, [side]: [...p[side], picture] }));
  const adding = usePictures(addFile);
  const sounds = useSounds(addFile, [...pictures.front, ...pictures.back].flatMap((p) => p.added ?? []));
  /** Files that were dropped or pasted: sounds to the sounds, all else to the pictures. */
  const addFiles = (side: Side, files: File[]) => {
    const audio = files.filter(isSoundFile);
    const rest = files.filter((file) => !isSoundFile(file));
    if (audio.length > 0) void sounds.take(side, audio);
    if (rest.length > 0) void adding.take(side, rest);
  };
  const removePicture = (side: Side) => (at: number) => setPictures((p) => ({ ...p, [side]: p[side].filter((_, i) => i !== at) }));
  // Kept for the next card while the editor is open.
  const [reversed, setReversed] = useState(false);
  // What the tags field holds when it opens. "Save and add another" keeps the tags for the next card.
  const [openedTags, setOpenedTags] = useState(() => card?.tags.join(" ") ?? "");
  const [tagText, setTagText] = useState(openedTags);
  const tagsChanged = parseTags(tagText).join(" ") !== openedTags;
  const star = useStarCard(card);
  // An empty field is named only after you leave it, or try to save.
  const [passed, setPassed] = useState({ front: false, back: false });
  const [tried, setTried] = useState(false);
  // The deck of the card. A new card starts in the deck you are on.
  const home = card?.deckId ?? deckId;
  const [target, setTarget] = useState(home);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const frontField = useRef<HTMLTextAreaElement>(null);

  const pictureTags = (list: EditedPicture[]) => list.map((p) => p.tag).join();
  const changed = (side: Side, text: string) => text !== opened[side].text || pictureTags(pictures[side]) !== pictureTags(openPictures(opened[side]));
  const frontChanged = changed("front", front);
  const backChanged = changed("back", back);
  const empty = (side: Side, text: string) => text.trim() === "" && pictures[side].length === 0;
  // A field of an old card that you did not touch is not checked: it is not written.
  const frontEmpty = empty("front", front) && (!card || frontChanged);
  const backEmpty = empty("back", back) && (!card || backChanged);
  const canSave = !busy && !asking && !adding.busy && !sounds.busy && !sounds.held && engine !== null;
  const showFront = frontEmpty && (passed.front || tried);
  const showBack = backEmpty && (passed.back || tried);
  // Any unsaved change asks before it is thrown away.
  const moving = card !== undefined && target !== home;
  const dirty = frontChanged || backChanged || tagsChanged || moving || adding.busy || sounds.busy || sounds.held;
  // The line goes under the last field that needs it, once.
  const formattedUnder = opened.back.formatted ? "back" : opened.front.formatted ? "front" : null;
  // A press on a button is not leaving the field: a line that appears then would move the button away.
  const leftField = (side: "front" | "back") => (e: FocusEvent) => {
    if (!(e.relatedTarget instanceof HTMLButtonElement)) setPassed((p) => ({ ...p, [side]: true }));
  };

  // With nothing typed, Pause closes the editor, like Delete card. With typed text it stays, so nothing is lost.
  const pause = usePause(card, () => {
    if (!dirty) onClose();
  });

  // Where Discard goes, when it is not only out of the editor.
  const after = useRef<() => void>(null);
  /** Leaves for another card, and asks first if that would lose what you typed. */
  const openCard = (other: Card) => {
    // In the place of this editor, so that closing the other card goes back to the deck, not to this one.
    const open = () => (location.hash.startsWith("#/deck/") ? replace : go)({ name: "deck", id: other.deckId, card: other.id });
    if (!dirty) return open();
    sounds.stop();
    after.current = open;
    setAsking(true);
  };

  const close = () => {
    after.current = null;
    // The microphone stops at once. What it recorded stays for Keep editing.
    sounds.stop();
    if (asking) setAsking(false);
    else if (dirty) setAsking(true);
    else onClose();
  };

  const save = async (another: boolean) => {
    if (!canSave) return;
    if (frontEmpty || backEmpty) return setTried(true);
    setBusy(true);
    let moved: MovedCards | undefined;
    const stored = (side: Side, text: string) =>
      saveField(text, opened[side].formatted, ...([true, false].map((before) => pictures[side].filter((p) => p.before === before).map((p) => p.tag)) as [string[], string[]]));
    const added = [...pictures.front, ...pictures.back].flatMap((p) => (p.added ? [{ name: p.added.name, bytes: p.added.bytes }] : []));
    try {
      await change((e) =>
        card
          ? e.editCard(card.id, { ...(frontChanged && { front: stored("front", front) }), ...(backChanged && { back: stored("back", back) }), ...(tagsChanged && { tags: parseTags(tagText) }) }, ...(added.length > 0 ? [added] : []))
          : e.addCard(target, { front: stored("front", front), back: stored("back", back) }, { reversed, pictures: added, tags: parseTags(tagText) }),
      );
      // The text first: a card that leaves the deck closes this editor.
      if (moving) moved = await change((e) => e.moveCards([card.id], target));
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't save the card."));
      setBusy(false);
      return;
    }
    if (moved) {
      const undo = moved.undo;
      toast(movedText(flat, target, moved.ids.length), {
        action: {
          label: "Undo",
          onClick: () => void change(() => undo()).catch((e) => {
            console.error(e);
            toast.error(failedLine(e, "banki couldn't move the card back."));
          }),
        },
      });
    } else toast("Card saved.");
    setBusy(false);
    if (another && !card) {
      setFront("");
      setBack("");
      setPictures({ front: [], back: [] });
      adding.clear();
      sounds.clear();
      setPassed({ front: false, back: false });
      setTried(false);
      setOpenedTags(parseTags(tagText).join(" "));
      frontField.current?.focus();
    } else onClose();
  };

  const deleting = useDelete(card, onClose);

  // A file dropped on the editor is a picture or a sound: for the side under it, else for the back. Never an import (see
  // `ImportProvider`, which leaves a drop that is taken alone), so this listens before it does.
  const drop = useRef<(side: Side, files: File[]) => void>(() => {});
  drop.current = (side, files) => {
    if (asking || busy || fixed[side]) return;
    addFiles(side, files);
  };
  useEffect(() => {
    const files = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const over = (e: DragEvent) => files(e) && e.preventDefault();
    const dropped = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      const side = (e.target as Element).closest?.<HTMLElement>("[data-side]")?.dataset.side;
      drop.current(side === "front" ? "front" : "back", [...e.dataTransfer!.files]);
    };
    window.addEventListener("dragover", over, true);
    window.addEventListener("drop", dropped, true);
    return () => {
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("drop", dropped, true);
    };
  }, []);

  // A picture or a sound on the clipboard, with no text beside it, goes on the card. Text pastes as always.
  const paste = (side: Side) => (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files];
    if (files.length === 0 || e.clipboardData.getData("text/plain") !== "") return;
    e.preventDefault();
    addFiles(side, files);
  };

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
      <Sheet isOpen title={card ? "Discard your changes?" : "Discard this card?"} onClose={close}>
        {/* The key makes these new elements, not the form's reused, so the focus lands. */}
        <div key="ask" className="bk-dialog-actions">
          <Button autoFocus onPress={close}>Keep editing</Button>
          <Button variant="danger" onPress={() => (after.current ?? onClose)()}>Discard</Button>
        </div>
      </Sheet>
    );
  }

  /** The field of one side: its text, its pictures and the button that adds one. */
  const side = (name: Side) => {
    const [value, set, invalid] = name === "front" ? [front, setFront, showFront] : [back, setBack, showBack];
    return (
      <div className="bk-side" data-side={name}>
        {/* The button is outside the TextField, which would give its value to the file input too. */}
        <div className="bk-input">
          <TextField className="bk-field" value={value} onChange={set} onBlur={leftField(name)} autoFocus={name === "front" || fixed.front} isInvalid={invalid}>
            <Label>{name === "front" ? "Front" : "Back"}</Label>
            <GrowingArea inputRef={name === "front" ? frontField : undefined} rows={name === "front" ? 1 : 3} onPaste={paste(name)} />
          </TextField>
          <SoundButton side={name} adding={sounds} />
          <PictureButton side={name} onFiles={(files) => void adding.take(name, files)} />
        </div>
        {invalid && <span className="bk-err">Write something on the {name}.</span>}
        <Pictures side={name} pictures={pictures[name]} onRemove={removePicture(name)} />
        <Sounds side={name} pictures={pictures[name]} adding={sounds} onRemove={removePicture(name)} />
        {adding.refused === name && <p className="bk-err" role="alert">{NOT_A_PICTURE}</p>}
        {opened[name].formatted && <AsShown label={name === "front" ? "Front" : "Back"} source={value} />}
        {formattedUnder === name && <p className="bk-note">{FORMATTED_LINE}</p>}
        {name === "front" && <AlreadyHere deckId={target} cardId={card?.id} field={saveField(value, opened.front.formatted)} onOpen={openCard} />}
      </div>
    );
  };

  return (
    <Sheet isOpen title={card ? "Edit card" : "Add card"} onClose={close}>
      <div className="bk-form">
        <DeckSelect decks={flat} value={target} onChange={setTarget} />
        {fixed.front ? <FixedSide label="Front" html={card!.front} /> : side("front")}
        {fixed.back ? <FixedSide label="Back" html={card!.back} /> : side("back")}
        {!card && (
          <Checkbox className="bk-check bk-check-line" isSelected={reversed} onChange={setReversed}>
            {({ isSelected }) => (
              <>
                <span className="bk-check-box">{isSelected && <IconCheck />}</span>
                Also ask back to front
              </>
            )}
          </Checkbox>
        )}
        <TagsField value={tagText} onChange={setTagText} />
        {/* A choice for the start of a card: with a sound or a recording here, it would be lost. */}
        {!card && !sounds.busy && !sounds.held && ![...pictures.front, ...pictures.back].some(isSound) && (
          <RACButton
            className="bk-textaction bk-hide-parts"
            isDisabled={busy || adding.busy}
            onPress={() => onHide({ startDeck: target, header: front, extra: back, tags: tagText, picture: [...pictures.front, ...pictures.back].find((p) => p.added)?.added })}
          >
            <IconPicture />Hide parts of a picture
          </RACButton>
        )}
        {card?.linked && <p className="bk-note">{card.cardsChanged > 2 ? `All ${card.cardsChanged} cards change when you save.` : "Both cards change when you save."}</p>}
        {card && formattedUnder === null && <p className="bk-note">{nextNote({ ...card, paused: pause.paused }, Date.now())}</p>}
        <div className="bk-dialog-actions bk-editor-actions">
          <Button variant="secondary" onPress={close}>Cancel</Button>
          {!card && <Button variant="secondary" isDisabled={!canSave} onPress={() => void save(true)}>Save and add another</Button>}
          <Button isDisabled={!canSave} onPress={() => void save(false)}>Save</Button>
        </div>
        {card && (
          <div className="bk-editor-more">
            <StarButton {...star} />
            <PauseButton {...pause} />
            <RACButton className="bk-textaction is-danger" isDisabled={busy || deleting.busy} onPress={() => void deleting.remove()}>Delete card</RACButton>
          </div>
        )}
      </div>
    </Sheet>
  );
}
