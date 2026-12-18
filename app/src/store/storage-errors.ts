import { OutOfRoom, StorageBlocked } from "../engine/store";

export const SQLITE_IOERR = 10;
export const SQLITE_FULL = 13;

/** Below this much free space, an I/O error is taken to mean a full disk. */
const LITTLE_ROOM = 50 * 1024 * 1024;

/** Free bytes the browser grants this site, or null when it cannot say. */
async function roomLeft(): Promise<number | null> {
  try {
    const { quota, usage } = (await navigator.storage?.estimate?.()) ?? {};
    return quota === undefined || usage === undefined ? null : quota - usage;
  } catch {
    return null;
  }
}

/**
 * Throws `OutOfRoom` when a package of `size` bytes cannot fit. A package unpacks to a few times its size,
 * and the headroom keeps the write from filling the disk to the last byte.
 */
export async function checkRoom(size: number): Promise<void> {
  const left = await roomLeft();
  if (left !== null && left < size * 3 + LITTLE_ROOM) throw new OutOfRoom();
}

/**
 * Turns what a store write threw into `OutOfRoom` or `StorageBlocked`; any other error comes back as it was.
 *
 * Tested: SQLITE_FULL from a real database with a page limit (`store/sqlite.test.ts`, `engine/import.test.ts`).
 * Not tested, because no test browser can fill an OPFS disk: wa-sqlite's OPFS pool VFS does not map a quota
 * error, so it can surface as SQLITE_IOERR or as an escaped QuotaExceededError. Both are read here as a full
 * disk, SQLITE_IOERR only when the browser's own estimate shows little room left. `checkRoom` stops the
 * likely cases before the write starts.
 */
export async function storageError(e: unknown): Promise<unknown> {
  if (!(e instanceof Error)) return e;
  const code = (e as { code?: unknown }).code;
  // An extended result code keeps the base code in its low byte.
  const base = typeof code === "number" ? code & 0xff : null;
  if (e.name === "QuotaExceededError" || base === SQLITE_FULL) return new OutOfRoom();
  if (e.name === "SecurityError" || e.name === "NotAllowedError") return new StorageBlocked();
  if (base === SQLITE_IOERR) {
    const left = await roomLeft();
    if (left !== null && left < LITTLE_ROOM) return new OutOfRoom();
  }
  return e;
}
