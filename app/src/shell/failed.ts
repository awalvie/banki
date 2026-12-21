/** Errors whose own message is the line the screen shows: a full or blocked disk, a backup that cannot be restored, and a deck that is gone. */
const OWN_LINE = ["OutOfRoom", "StorageBlocked", "NotABackup", "BackupTooNew", "BrokenBackup", "DeckNotFound"];

/** Errors the user causes: a wrong file, a repeat, a cancel, a second tab. The screen explains them, so they are not logged. */
const EXPECTED = ["AbortError", "AlreadyHere", "NotAnAnkiDeck", "BrokenFile", "NotABackup", "StoreLocked"];
export const logUnexpected = (e: unknown) => {
  if (!(e instanceof Error && EXPECTED.includes(e.name))) console.error(e);
};

/** The toast for a failed write: the engine's own line for those errors, else `fallback`. */
export const failedLine = (e: unknown, fallback: string) => (e instanceof Error && OWN_LINE.includes(e.name) ? e.message : fallback);
