import { toast } from "sonner";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { starredText, STAR_FAILED } from "./organise-words";

/**
 * Star or unstar cards, with a toast that can take it back. `after` runs after the change and after its Undo.
 * true when it worked.
 */
export function useStar(after?: () => void | Promise<unknown>) {
  const { change } = useEngine();
  const failed = (e: unknown) => {
    console.error(e);
    toast.error(failedLine(e, STAR_FAILED));
  };
  return async (cardIds: number[], starred: boolean) => {
    try {
      const done = await change((e) => e.setStarred(cardIds, starred));
      await after?.();
      if (done.ids.length > 0) {
        toast(starredText(done.ids.length, starred), {
          action: { label: "Undo", onClick: () => void change(() => done.undo()).then(after).catch(failed) },
        });
      }
      return true;
    } catch (e) {
      failed(e);
      return false;
    }
  };
}
