import type { Engine, MediaFile } from "../engine";

// Plays the sounds of a card, in the browser and in the card face of the phone app.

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

let playing: { audio: HTMLAudioElement; url: string } | null = null;
/** Counts the plays and stops. A play that finds a newer number after its wait gives up. */
let turn = 0;

/** Stops the sound and frees its file. Safe to call at any time. */
export function stopSound() {
  turn++;
  if (!playing) return;
  playing.audio.pause();
  URL.revokeObjectURL(playing.url);
  playing = null;
}

/**
 * Plays one stored sound by the name the card text uses. A new sound stops the one before.
 * A play that a newer play or a stop cuts short is not an error.
 * Throws `SoundNotFound`, `SoundBlocked`, `SoundUnsupported`, or the browser's own error.
 */
export async function playSound(media: Engine["media"], name: string): Promise<void> {
  stopSound();
  const mine = turn;
  const file = (await media([name])).get(name);
  if (mine !== turn) return;
  if (!file) throw new SoundNotFound(name);
  const url = objectUrl(file);
  const audio = new Audio(url);
  playing = { audio, url };
  audio.addEventListener("ended", () => playing?.audio === audio && stopSound());
  try {
    await audio.play();
  } catch (e) {
    const kind = e instanceof DOMException ? e.name : "";
    if (playing?.audio === audio) stopSound();
    if (kind === "AbortError") return;
    if (kind === "NotAllowedError") throw new SoundBlocked(name, { cause: e });
    if (kind === "NotSupportedError") throw new SoundUnsupported(name, { cause: e });
    throw e;
  }
}

/** What to tell the user when `playSound` throws. */
export function soundFailedLine(e: unknown): string {
  if (e instanceof SoundNotFound) return "banki can't find that sound in the deck.";
  if (e instanceof SoundBlocked) return "Your browser blocked the sound. Press play again.";
  if (e instanceof SoundUnsupported) return "banki can't play that kind of sound file.";
  console.error(e);
  return "banki couldn't play that sound.";
}
