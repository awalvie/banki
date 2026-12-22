import { useCallback } from "react";
import { toast } from "sonner";
import { useEngine } from "./engine-context";
import { playSound, soundFailedLine } from "./sound-player";
import { stopSpeech } from "./speech";

export * from "./sound-player";

/** `play(name)` for a screen: plays the sound, and shows a toast for each way it can fail. */
export function useSound() {
  const { engine } = useEngine();
  return useCallback(async (name: string) => {
    if (!engine) return;
    stopSpeech();
    try {
      await playSound(engine.media, name);
    } catch (e) {
      toast.error(soundFailedLine(e));
    }
  }, [engine]);
}
