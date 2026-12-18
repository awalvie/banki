import { useCallback } from "react";
import { toast } from "sonner";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";

/**
 * Run one engine write, then read the decks again. A failure shows `failed` as a toast and gives back undefined.
 * The run itself ignores a write that comes while another is saving, so a held key cannot rate two cards.
 */
export function useWrite() {
  const { change } = useEngine();
  return useCallback(async <T,>(work: () => Promise<T>, failed: string): Promise<T | undefined> => {
    try {
      return await change(work);
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, failed));
      return undefined;
    }
  }, [change]);
}
