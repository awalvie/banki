// What Backup and Restore say. The web and the phone app both read it.
import { failedLine } from "./failed";

/** What a failed restore shows: the line, and for a full disk what to do. */
export const restoreError = (e: unknown) => ({
  title: failedLine(e, "banki couldn't restore that backup."),
  line: e instanceof Error && e.name === "OutOfRoom" ? "Free some space on this device and try again. Nothing was changed." : null,
});

export type RestoreFailure = ReturnType<typeof restoreError>;
