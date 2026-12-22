/*
 * Read aloud with the browser's `speechSynthesis` (ADR 0012). Only a voice that works on the device is used: the
 * others send the text to a server. Every utterance gets such a voice, never the default of the browser.
 */
import { useSyncExternalStore } from "react";

type Voice = Pick<SpeechSynthesisVoice, "lang" | "localService" | "default" | "voiceURI">;

const synth = () => (typeof speechSynthesis === "undefined" ? null : speechSynthesis);

export const localVoices = <V extends Voice>(voices: V[]): V[] => voices.filter((v) => v.localService === true);

/** "nb_NO" (Android) is "nb-NO". */
export const languageTag = (lang: string) => lang.replaceAll("_", "-");

/** The local voice for a language: the same tag, else the same language of another country. */
export function voiceFor<V extends Voice>(voices: V[], lang: string): V | null {
  const want = languageTag(lang).toLowerCase();
  const tag = (v: V) => languageTag(v.lang).toLowerCase();
  const local = localVoices(voices).sort((a, b) => Number(b.default) - Number(a.default));
  return local.find((v) => tag(v) === want) ?? local.find((v) => tag(v).split("-")[0] === want.split("-")[0]) ?? null;
}

export function stopSpeech() {
  synth()?.cancel();
}

/** Say `text` with a local voice of `lang`. Stops what is said now. false: nothing to say, or no such voice. */
export function speak(text: string, lang: string): boolean {
  const speech = synth();
  if (!speech) return false;
  speech.cancel();
  const voice = voiceFor(speech.getVoices(), lang);
  if (!voice || !text) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  speech.speak(utterance);
  return true;
}

const NONE: SpeechSynthesisVoice[] = [];
let voices = NONE;

/** The local voices now. The same array until they change. */
function readVoices() {
  const next = localVoices(synth()?.getVoices() ?? []);
  const key = (list: Voice[]) => list.map((v) => `${v.voiceURI} ${v.lang}`).join("\n");
  if (key(next) !== key(voices)) voices = next;
  return voices;
}

/** The voices of the device. A browser can load them late, and says so with `voiceschanged`. */
export const useVoices = () =>
  useSyncExternalStore((onChange) => {
    synth()?.addEventListener?.("voiceschanged", onChange);
    return () => synth()?.removeEventListener?.("voiceschanged", onChange);
  }, readVoices);

const names = new Intl.DisplayNames(["en"], { type: "language" });

/** "Norwegian Bokmål (Norway)" for "nb-NO". */
export function languageName(lang: string): string {
  try {
    return names.of(languageTag(lang)) ?? lang;
  } catch {
    return lang;
  }
}
