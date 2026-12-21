/**
 * Which disk store the worker opens. OPFS when the browser has it, IndexedDB only when it does not.
 * OPFS files can be open in one worker at a time, so a second tab must not fall back to another, empty store.
 */

/** Another tab holds the decks. */
export class StoreLocked extends Error {
  override name = "StoreLocked";
  constructor() {
    super("banki is open in another tab.");
  }
}

type Scope = { navigator: { storage?: { getDirectory?: () => Promise<unknown> } }; FileSystemFileHandle?: { prototype: object } };

/**
 * False only when this browser has no OPFS for this page: plain `http`, no sync access handles, or storage refused
 * (some private windows). Any other failure is not "no OPFS": the decks may be there.
 */
export async function hasOpfs(scope: Scope): Promise<boolean> {
  const { storage } = scope.navigator;
  if (!storage?.getDirectory || !scope.FileSystemFileHandle || !("createSyncAccessHandle" in scope.FileSystemFileHandle.prototype)) return false;
  try {
    await storage.getDirectory();
  } catch (e) {
    return !(e instanceof Error && e.name === "SecurityError");
  }
  return true;
}

/** A tab that reloads or has just closed can hold its files for a moment. About two seconds in all. */
const WAITS = [100, 200, 400, 600, 800];

/**
 * Takes the lock, then opens the store, and tries again for a short time while another tab has either.
 * `lock` says whether this worker now holds the lock. It is not asked again once it does. Throws `StoreLocked`.
 */
export async function openDisk<T>({ lock, open, sleep }: { lock: () => Promise<boolean>; open: () => Promise<T>; sleep: (ms: number) => Promise<unknown> }): Promise<T> {
  let mine = false;
  for (let i = 0; ; i++) {
    mine ||= await lock();
    if (mine) {
      try {
        return await open();
      } catch (e) {
        // What OPFS says when another worker has a file open, for example a tab with a banki from before the lock.
        if (!(e instanceof Error && e.name === "NoModificationAllowedError")) throw e;
      }
    }
    if (i === WAITS.length) throw new StoreLocked();
    await sleep(WAITS[i]);
  }
}
