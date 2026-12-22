import { useEffect, useRef, useState } from "react";
import { Button as RACButton, FileTrigger } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { isAudioName, mediaRefs, soundMark, type Engine, type NewPicture } from "../engine";
import { CardMedia, type MediaButton } from "./card-media";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { IconClose, IconSound } from "./icons";
import type { EditedPicture, Side } from "./pictures-field";
import { canRecord, createRecorder, MAX_SECONDS, type Recording } from "./recorder";
import { stopSound, useSound } from "./sound";
import "./sounds-field.css";

/** The largest sound file that banki takes, in bytes. */
export const MAX_SOUND_BYTES = 10 * 1024 * 1024;

/**
 * The focus is in the box that is about to go, or nowhere: it goes to the field of the side. Else the sheet would put
 * it on its first control, the deck list. That list and each button take Ctrl+Enter for themselves, so only a field
 * can save. With touch it goes to the sound button instead: a field would bring up the keyboard.
 */
function keepFocus(side: Side) {
  const at = document.activeElement;
  if (at && at !== document.body && !at.closest(".bk-rec, .bk-snd")) return;
  const touch = window.matchMedia?.("(pointer: coarse)").matches;
  document.querySelector<HTMLElement>(`[data-side="${side.replace(/["\\]/g, "\\$&")}"] ${touch ? ".bk-snd-add" : "textarea"}`)?.focus();
}

export const isSoundFile = (file: File) => file.type.startsWith("audio/") || isAudioName(file.name);

const PressButton: MediaButton = ({ className, label, onPress, children }) => (
  <RACButton className={className} aria-label={label} onPress={onPress}>{children}</RACButton>
);

/** A player for one sound mark. A sound added now plays from memory: it is not stored yet. */
function Player({ name, added }: { name: string; added?: NewPicture }) {
  const { engine } = useEngine();
  const { toggle } = useSound();
  const [local] = useState((): Engine["media"] | undefined => added && (async () => new Map([[added.name, { bytes: added.bytes.slice(), type: "" }]])));
  const media = local ?? engine?.media;
  // A sound ends with its player: taken off the card, thrown away, or the editor closed.
  useEffect(() => stopSound, []);
  return (
    <CardMedia names={[name]} media={media} Button={PressButton} onToggle={(played) => void toggle(played, local)} />
  );
}

/**
 * Takes sound files and recordings for a side. The new files wait in memory, as new pictures do. `files` are the
 * ones that already wait.
 */
export function useSounds(add: (side: Side, sound: EditedPicture) => void, files: NewPicture[]) {
  const { engine } = useEngine();
  const [busy, setBusy] = useState(0);
  const [refused, setRefused] = useState<{ side: Side; line: string } | null>(null);
  /** The side whose box to record or choose a file is open. */
  const [panel, setPanel] = useState<Side | null>(null);
  const [recording, setRecording] = useState<Recording>({ step: "idle" });
  const [recorder, setRecorder] = useState<ReturnType<typeof createRecorder> | null>(null);
  useEffect(() => {
    const made = createRecorder(setRecording);
    setRecorder(made);
    return () => made.close();
  }, []);
  const waiting = useRef(files);
  waiting.current = files;

  const put = async (side: Side, wanted: string, bytes: Uint8Array) => {
    const name = await engine!.soundName(wanted, bytes, waiting.current);
    waiting.current = [...waiting.current, { name, bytes }];
    add(side, { tag: soundMark(name), before: false, added: { name, bytes, url: "" } });
  };
  const run = async (work: () => Promise<void>) => {
    setRefused(null);
    setBusy((n) => n + 1);
    try {
      await work();
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't add the sound."));
    }
    setBusy((n) => n - 1);
  };
  const shut = () => {
    if (panel) keepFocus(panel);
    setPanel(null);
  };
  const close = () => {
    recorder?.cancel();
    shut();
  };

  return {
    panel,
    recording,
    refused,
    busy: busy > 0,
    /** Asking or recording, or a recording that is not kept or thrown away. A save would lose it. */
    held: ["asking", "recording", "done"].includes(recording.step),
    open: (side: Side) => (panel === side ? close() : (recorder?.cancel(), setRefused(null), setPanel(side))),
    close,
    record: () => void recorder?.start(),
    stop: () => recorder?.stop(),
    throwAway: () => recorder?.cancel(),
    keep: () => {
      if (recording.step !== "done" || !panel) return;
      // As Anki names a recording (`rec<time>.mp3`), with the ending of what the browser records.
      void run(() => put(panel, `rec${Math.floor(Date.now() / 1000)}.${recording.ext}`, recording.bytes));
      close();
    },
    take: (side: Side, chosen: File[]) =>
      run(async () => {
        for (const file of chosen) {
          if (!isAudioName(file.name)) setRefused({ side, line: "banki can't use that file as a sound." });
          else if (file.size > MAX_SOUND_BYTES) setRefused({ side, line: "That sound is over 10 MB. banki takes smaller ones." });
          else {
            await put(side, file.name, new Uint8Array(await file.arrayBuffer()));
            keepFocus(side);
            setPanel(null);
          }
        }
      }),
    clear: () => (setRefused(null), close()),
  };
}

export type SoundsAdding = ReturnType<typeof useSounds>;

/** The small button in the corner of a field, beside the picture button. */
export function SoundButton({ side, adding }: { side: Side; adding: SoundsAdding }) {
  return (
    <RACButton className="bk-icon bk-pic-add bk-snd-add" aria-label={`Add a sound to the ${side}`} aria-expanded={adding.panel === side} onPress={() => adding.open(side)}>
      <IconSound />
    </RACButton>
  );
}

const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

const NO_MICROPHONE: Partial<Record<Recording["step"], string>> = {
  refused: "banki may not use the microphone. Allow it in your browser, then try again.",
  "no-mic": "No microphone found.",
  failed: "banki couldn't record.",
};

/** Record a sound, or choose a file. Each state has its own keys, so the focus lands on its first button. */
function Panel({ side, adding }: { side: Side; adding: SoundsAdding }) {
  const { recording } = adding;
  const can = canRecord();
  const choose = (
    <FileTrigger acceptedFileTypes={["audio/*"]} allowsMultiple onSelect={(files) => files && void adding.take(side, [...files])}>
      <Button variant="secondary" size="sm" autoFocus={can !== "yes"}>Choose a file</Button>
    </FileTrigger>
  );
  if (recording.step === "asking" || recording.step === "recording") {
    return (
      <div className="bk-rec" key="live">
        <p className="bk-note" role="status">{recording.step === "asking" ? "Allow the microphone to record." : "Recording"}</p>
        {recording.step === "recording" && <p className="bk-rec-time">{time(recording.seconds)} of {time(MAX_SECONDS)}</p>}
        <div className="bk-rec-row">
          {recording.step === "recording" && <Button variant="secondary" size="sm" autoFocus onPress={adding.stop}>Stop</Button>}
          {/* The key keeps it apart from Stop, so that Stop takes the focus when the recording starts. */}
          <Button key="cancel" variant="secondary" size="sm" autoFocus={recording.step === "asking"} onPress={adding.throwAway}>Cancel</Button>
        </div>
      </div>
    );
  }
  if (recording.step === "done") {
    return (
      <div className="bk-rec" key="done">
        <Take bytes={recording.bytes} ext={recording.ext} />
        <div className="bk-rec-row">
          <Button variant="secondary" size="sm" autoFocus onPress={adding.keep}>Keep</Button>
          <Button variant="secondary" size="sm" onPress={adding.throwAway}>Throw away</Button>
        </div>
      </div>
    );
  }
  const line = NO_MICROPHONE[recording.step] ?? (can === "insecure" ? "Recording needs https. You can still choose a file." : can === "no" ? "This browser can't record sound." : "");
  return (
    <div className="bk-rec" key="start">
      {line && <p className="bk-note" role="status">{line}</p>}
      <div className="bk-rec-row">
        {can === "yes" && <Button variant="secondary" size="sm" autoFocus onPress={adding.record}>Record</Button>}
        {choose}
      </div>
    </div>
  );
}

/** The recording, to hear before it is kept. */
function Take({ bytes, ext }: { bytes: Uint8Array; ext: string }) {
  return <Player name={`recording.${ext}`} added={{ name: `recording.${ext}`, bytes }} />;
}

/** The sounds and videos of a side, each with its player and a button that takes it off the card, and the open box. */
export function Sounds({ side, pictures, adding, onRemove }: { side: Side; pictures: EditedPicture[]; adding: SoundsAdding; onRemove: (at: number) => void }) {
  const sounds = pictures.flatMap(({ tag, added }, at) => {
    const name = tag.startsWith("[sound:") ? mediaRefs(tag).sounds[0] : undefined;
    return name ? [{ name, added, at }] : [];
  });
  return (
    <>
      {sounds.length > 0 && (
        <ul className="bk-snds" data-uicheck-user>
          {sounds.map(({ name, added, at }) => (
            <li key={`${at}-${name}`} className="bk-snd">
              <Player name={name} added={added} />
              <span className="bk-snd-name" title={name}>{name}</span>
              <RACButton className="bk-icon bk-snd-remove" aria-label={`Remove ${name} from the ${side}`} onPress={() => (keepFocus(side), onRemove(at))}><IconClose /></RACButton>
            </li>
          ))}
        </ul>
      )}
      {adding.panel === side && <Panel side={side} adding={adding} />}
      {adding.refused?.side === side && <p className="bk-err" role="alert">{adding.refused.line}</p>}
    </>
  );
}
