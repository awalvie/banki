import { isVideoName, mediaType, type Engine, type MediaFile } from "../engine";

// Plays the sounds and videos of a card, in the browser and in the card face of the phone app. One thing plays at a time.

/**
 * An address for a stored file. The caller frees it with `URL.revokeObjectURL`. A row's bytes are a fresh copy (the store clones them), so the Blob can take them as they are.
 * An SVG gets a data: address: a blob: address has banki's origin, so an SVG opened from it in a new tab could run its scripts there.
 */
export const objectUrl = (file: MediaFile) =>
  file.type === "image/svg+xml"
    ? `data:${file.type};base64,${btoa(Array.from(file.bytes, (b) => String.fromCharCode(b)).join(""))}`
    : URL.createObjectURL(new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.type }));

/** The deck holds no file with that name. */
export class SoundNotFound extends Error {}
/** The browser wants a tap before it plays sound. */
export class SoundBlocked extends Error {}
/** The browser cannot decode this kind of file. */
export class SoundUnsupported extends Error {}

export const SPEEDS = [1, 0.75, 0.5];
const SPEED_KEY = "banki-speed";

function readSpeed() {
  try {
    const stored = Number(localStorage.getItem(SPEED_KEY));
    return SPEEDS.includes(stored) ? stored : 1;
  } catch {
    return 1;
  }
}

/** What the screen shows: the name that plays now (null when paused), the speed, and the names that failed. */
let state = { playing: null as string | null, speed: readSpeed(), failed: new Set<string>() };
const listeners = new Set<() => void>();
const set = (change: Partial<typeof state>) => {
  state = { ...state, ...change };
  listeners.forEach((f) => f());
};
export const soundState = () => state;
export const watchSound = (onChange: () => void) => {
  listeners.add(onChange);
  return () => void listeners.delete(onChange);
};

export function setSpeed(speed: number) {
  try {
    localStorage.setItem(SPEED_KEY, String(speed));
  } catch {
    // The speed then lasts until the page goes.
  }
  if (current) current.el.playbackRate = speed;
  set({ speed });
}

/** The speed after this one: the button and its key go round. */
export const speedAfter = (speed: number): number => SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;

/** Can this device play a sound of that name? A test browser that cannot tell counts as yes. */
export function canPlaySound(name: string): boolean {
  if (typeof document === "undefined") return true;
  const probe = document.createElement("audio");
  return probe.canPlayType(mediaType(name)) !== "" || probe.canPlayType("audio/wav") === "";
}

/** `url` is set for a sound, which this file made. A video has its own element and address. */
let current: { name: string; el: HTMLMediaElement; url?: string } | null = null;
/** Counts the plays and stops. A play that finds a newer number after its wait gives up. */
let turn = 0;

/** Stops what plays and frees its file. Safe to call at any time. */
export function stopSound() {
  turn++;
  const was = current;
  current = null;
  if (was) {
    was.el.pause();
    if (was.url) URL.revokeObjectURL(was.url);
  }
  // A video that was started by hand, too.
  if (typeof document !== "undefined") document.querySelectorAll("video").forEach((video) => video.pause());
  if (state.playing !== null) set({ playing: null });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The video box of the card that shows this name, once it has its file. Not the unseen copy that holds room. */
async function videoBox(name: string): Promise<HTMLVideoElement | null> {
  for (let tries = 0; tries < 40; tries++) {
    const found = [...document.querySelectorAll("video")].find((v) => v.dataset.name === name && !v.closest(".bk-reserve") && v.src !== "");
    if (found) return found;
    await sleep(50);
  }
  return null;
}

type Report = (e: unknown) => void;

/** Plays the first name, and the next ones as each ends. */
async function start(media: Engine["media"], names: string[], report: Report): Promise<void> {
  stopSound();
  const mine = turn;
  const [name, ...rest] = names;
  if (name === undefined) return;
  const next = () => (rest.length > 0 ? start(media, rest, report).catch(report) : stopSound());

  let el: HTMLMediaElement;
  let url: string | undefined;
  if (isVideoName(name)) {
    const video = await videoBox(name);
    if (mine !== turn) return;
    // A video that did not load says so in its own place.
    if (!video) return void next();
    el = video;
    el.currentTime = 0;
  } else {
    const file = (await media([name])).get(name);
    if (mine !== turn) return;
    if (!file) throw new SoundNotFound(name);
    url = objectUrl(file);
    el = new Audio(url);
  }
  current = { name, el, url };
  el.preservesPitch = true;
  el.playbackRate = state.speed;
  const isMine = () => current?.el === el && turn === mine;
  el.addEventListener("ended", () => isMine() && void next(), { once: true });
  el.addEventListener("pause", () => isMine() && set({ playing: null }));
  el.addEventListener("play", () => isMine() && set({ playing: name }));
  set({ playing: name });
  try {
    await el.play();
  } catch (e) {
    const kind = e instanceof DOMException ? e.name : "";
    if (current?.el === el) stopSound();
    if (kind === "AbortError") return;
    if (kind === "NotAllowedError") throw new SoundBlocked(name, { cause: e });
    if (kind === "NotSupportedError") {
      set({ failed: new Set(state.failed).add(name) });
      throw new SoundUnsupported(name, { cause: e });
    }
    throw e;
  }
}

/**
 * Plays stored sounds and videos by the names the card text uses, one after the other. A new play stops the one
 * before. A play that a newer play or a stop cuts short is not an error.
 * Throws for the first name; `report` gets the errors of the later ones.
 */
export const playSounds = (media: Engine["media"], names: string[], report: Report = console.error): Promise<void> => start(media, names, report);

export const playSound = (media: Engine["media"], name: string): Promise<void> => start(media, [name], console.error);

/** The play button: plays the name, or pauses it, or goes on where it was paused. A row of sounds goes on after it. */
export async function toggleSound(media: Engine["media"], name: string): Promise<void> {
  if (current?.name !== name) return playSound(media, name);
  if (state.playing === name) {
    current.el.pause();
    set({ playing: null });
  } else {
    set({ playing: name });
    await current.el.play();
  }
}

/**
 * For a sound that starts by itself: a missing, blocked or unknown file gives no message on each card. The play button
 * gives the reason when it is pressed.
 */
export function reportQuietly(e: unknown) {
  if (!(e instanceof SoundNotFound || e instanceof SoundBlocked || e instanceof SoundUnsupported)) console.error(e);
}

/** What to tell the user when a play throws. */
export function soundFailedLine(e: unknown): string {
  if (e instanceof SoundNotFound) return "banki can't find that sound in the deck.";
  if (e instanceof SoundBlocked) return "Your browser blocked the sound. Press play again.";
  if (e instanceof SoundUnsupported) return "banki can't play that kind of sound file.";
  console.error(e);
  return "banki couldn't play that sound.";
}
