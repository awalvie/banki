/** The toast for a failed write: the storage lines when the disk is full or blocked, else `fallback`. */
export const failedLine = (e: unknown, fallback: string) =>
  e instanceof Error && (e.name === "OutOfRoom" || e.name === "StorageBlocked") ? e.message : fallback;
