import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { useEngine } from "./engine-context";
import { playSounds, soundFailedLine, toggleSound } from "./sound-player";
import { stopSpeech } from "./speech";

export * from "./sound-player";

const report = (e: unknown) => void toast.error(soundFailedLine(e));

/** The play actions of a screen: a toast for each way they can fail, and a voice that reads stops. */
export function useSound() {
  const { engine } = useEngine();
  const run = useCallback(async (play: (media: NonNullable<typeof engine>["media"]) => Promise<void>) => {
    if (!engine) return;
    stopSpeech();
    try {
      await play(engine.media);
    } catch (e) {
      report(e);
    }
  }, [engine]);
  return useMemo(() => ({
    /** `from`: for a file that is not stored yet. */
    toggle: (name: string, from?: NonNullable<typeof engine>["media"]) => run((media) => toggleSound(from ?? media, name)),
    playAll: (names: string[]) => run((media) => playSounds(media, names, report)),
  }), [run]);
}
