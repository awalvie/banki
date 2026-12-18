import { useState } from "react";
import { FileTrigger } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { noteBackup, noteRestored, useBackupAt, useBackupState } from "./backup-state";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { backupFileName, backupTimeText } from "./format";
import { go } from "./route";
import { Sheet } from "./Sheet";

/** What a failed restore shows: the line, and for a full disk what to do. */
const restoreError = (e: unknown) => ({
  title: failedLine(e, "banki couldn't restore that backup."),
  line: e instanceof Error && e.name === "OutOfRoom" ? "Free some space on this device and try again. Nothing was changed." : null,
});

type RestoreError = ReturnType<typeof restoreError>;

/**
 * The two quiet hints, from one rule. The nav dot shows while there are decks and no backup holds their latest
 * decks and cards (none yet, or an add, edit or delete since; a rating does not count). The Decks line shows only until
 * the first backup, and only where the browser keeps the data: the memory fallback has its own line.
 */
export function useBackupHint() {
  const { decks, mode } = useEngine();
  const state = useBackupState();
  const unsaved = decks.length > 0 && state !== "saved";
  return { dot: unsaved, line: unsaved && state === null && mode === "opfs" };
}

/** Hands the bytes to the browser as a download. */
function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  // The click starts the download at once, so the URL can go.
  setTimeout(() => URL.revokeObjectURL(url));
}

/**
 * The restore steps: pick a file, confirm, replace. `onRestored` runs when the data is replaced.
 * The Backup sheet and the error screen both use it.
 */
export function useRestore(onRestored: () => void) {
  const { restore } = useEngine();
  const [picked, setPicked] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RestoreError | null>(null);

  return {
    picked,
    busy,
    error,
    pick(file: File) {
      setError(null);
      setPicked(file);
    },
    clearError: () => setError(null),
    cancel: () => setPicked(null),
    async confirm() {
      if (!picked || !restore) return;
      setBusy(true);
      try {
        await restore(new Uint8Array(await picked.arrayBuffer()));
        noteRestored();
        setPicked(null);
        // An Undo that was on screen would bring back a card or deck that the backup does not hold.
        toast.dismiss();
        onRestored();
        toast("Backup restored.");
      } catch (e) {
        console.error(e);
        setPicked(null);
        setError(restoreError(e));
      } finally {
        setBusy(false);
      }
    },
  };
}

/** The picker button of a restore. */
export function RestoreButton({ restore, variant = "secondary", isDisabled }: { restore: ReturnType<typeof useRestore>; variant?: "primary" | "secondary"; isDisabled?: boolean }) {
  return (
    <FileTrigger onSelect={(files) => files?.[0] && restore.pick(files[0])}>
      <Button variant={variant} isDisabled={isDisabled || restore.busy}>Restore from backup</Button>
    </FileTrigger>
  );
}

/** The question before a restore replaces the data. */
export function RestoreConfirm({ restore }: { restore: ReturnType<typeof useRestore> }) {
  return (
    <Sheet isOpen={restore.picked !== null} onClose={() => !restore.busy && restore.cancel()} title="Restore from backup?" alert>
      <div className="bk-form">
        <p className="bk-dialog-body">This replaces what is here now.</p>
        <div className="bk-dialog-actions is-danger">
          <Button variant="secondary" autoFocus isDisabled={restore.busy} onPress={restore.cancel}>Cancel</Button>
          <Button isDisabled={restore.busy} onPress={() => void restore.confirm()}>{restore.busy ? "Restoring…" : "Restore"}</Button>
        </div>
      </div>
    </Sheet>
  );
}

/** The failed restore, as lines. */
export function RestoreError({ error }: { error: RestoreError | null }) {
  return error && (
    <div role="alert">
      <p className="bk-err">{error.title}</p>
      {error.line && <p className="bk-err-line">{error.line}</p>}
    </div>
  );
}

/** A sun over two hills in the colours of the landscapes. Calm, and the same on every screen size. */
function BackupArt() {
  return (
    <svg className="bk-backup-art" viewBox="0 0 320 80" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="320" height="80" style={{ fill: "var(--n-sky)" }} />
      <circle cx="232" cy="30" r="14" style={{ fill: "var(--n-sun)" }} />
      <path d="M-10 62C40 38 80 30 120 40c30 8 50 22 90 18 40-4 80-20 130-6v28H-10z" style={{ fill: "var(--n-far)" }} />
      <path d="M-10 80V66c50-12 100-14 150-4 50 10 100 8 190-8v26z" style={{ fill: "var(--n-near)" }} />
    </svg>
  );
}

/** The Backup sheet: save everything to one file, or restore from one. */
export function BackupDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { engine } = useEngine();
  const [saving, setSaving] = useState(false);
  const restore = useRestore(() => {
    onClose();
    go({ name: "decks" });
  });

  const save = async () => {
    if (!engine || saving) return;
    setSaving(true);
    try {
      download(await engine.backup(), backupFileName(Date.now()));
      noteBackup(Date.now());
      onClose();
      toast("Backup saved.");
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't make the backup."), { action: { label: "Try again", onClick: () => void save() } });
    } finally {
      setSaving(false);
    }
  };

  const busy = saving || restore.busy;
  const at = useBackupAt();
  return (
    <>
      <Sheet isOpen={isOpen && !restore.picked} onClose={() => { restore.clearError(); onClose(); }} title="Backup">
        <div className="bk-form">
          <BackupArt />
          <p className="bk-dialog-body">{at ? `Last backup: ${backupTimeText(at)}.` : "No backup yet."}</p>
          <RestoreError error={restore.error} />
          <div className="bk-dialog-actions is-stack">
            <Button isDisabled={!engine || busy} onPress={() => void save()}>Back up everything</Button>
            <RestoreButton restore={restore} isDisabled={!engine || busy} />
          </div>
        </div>
      </Sheet>
      <RestoreConfirm restore={restore} />
    </>
  );
}
