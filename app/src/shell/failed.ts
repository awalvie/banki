/** Errors whose own message is the line the screen shows: a full or blocked disk, and a backup that cannot be restored. */
const OWN_LINE = ["OutOfRoom", "StorageBlocked", "NotABackup", "BackupTooNew", "BrokenBackup"];

/** The toast for a failed write: the engine's own line for those errors, else `fallback`. */
export const failedLine = (e: unknown, fallback: string) => (e instanceof Error && OWN_LINE.includes(e.name) ? e.message : fallback);
