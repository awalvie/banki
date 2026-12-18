import { useCallback } from "react";
import { toast } from "sonner";
import type { MediaFile } from "../engine";
import { useEngine } from "./engine-context";

/** An object URL for a stored file. The caller frees it with `URL.revokeObjectURL`. */
export const objectUrl = (file: MediaFile) => URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.type }));

let playing: { audio: HTMLAudioElement; url: string } | null = null;

const stop = () => {
  if (!playing) return;
  playing.audio.pause();
  URL.revokeObjectURL(playing.url);
  playing = null;
};

/** Plays one stored sound file by the name the card text uses. A new sound stops the one before. */
export function useSound() {
  const { engine } = useEngine();
  return useCallback(async (name: string) => {
    try {
      const file = (await engine?.media([name]))?.get(name);
      if (!file) return void toast.error("banki can't find that sound in the deck.");
      stop();
      const url = objectUrl(file);
      const audio = new Audio(url);
      playing = { audio, url };
      audio.addEventListener("ended", () => playing?.audio === audio && stop());
      await audio.play();
    } catch (e) {
      console.error(e);
      toast.error("banki couldn't play that sound.");
    }
  }, [engine]);
}
