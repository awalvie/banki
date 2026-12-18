/** A deck of the file is already in banki. The message is the line the screen shows. */
export class AlreadyHere extends Error {
  override name = "AlreadyHere";
  constructor(readonly deck: string) {
    super(`${deck} is already here.`);
  }
}

/** The device has no room for the import. The write was rolled back, so nothing is saved. The message is the line the screen shows. */
export class OutOfRoom extends Error {
  override name = "OutOfRoom";
  constructor() {
    super("banki ran out of room.");
  }
}

/** SQLITE_FULL, or the browser's own quota error. */
const SQLITE_FULL = 13;
export const isOutOfRoom = (e: unknown) =>
  e instanceof Error && (e.name === "QuotaExceededError" || (e as { code?: unknown }).code === SQLITE_FULL);
