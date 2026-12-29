import { useState } from "react";
import { FileTrigger } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { noteBackup, noteRestored, useBackupAt, useBackupState } from "./backup-state";
import { download } from "./download";
import { useEngine } from "./engine-context";
import { restoreError, type RestoreFailure } from "./backup-text";
import { failedLine, logUnexpected } from "./failed";
import { backupFileName, backupTimeText } from "./format";
import { isSqlite, NotABackup } from "../engine";
import { go } from "./route";
import { Sheet } from "./Sheet";
import { useSync } from "./sync-context";
import { keptLogin } from "./sync-steps";

/**
 * The two quiet hints, from one rule. The nav dot shows while there are decks and no backup holds their latest
 * decks and cards (none yet, an add, edit or delete since, or many ratings since). The Decks line shows only until
 * the first backup, and only where the browser keeps the data: the memory fallback has its own line.
 */
export function useBackupHint() {
  const { decks, mode } = useEngine();
  const state = useBackupState();
  const { login, timer } = useSync();
  // Signed in, the server has the decks too, so no hint. With the session ended, this device is on its own again.
  const onServer = login !== null && timer.problem !== "signed-out";
  const unsaved = decks.length > 0 && state !== "saved" && !onServer;
  return { dot: unsaved, changed: unsaved && state === "changed", line: unsaved && state === null && mode !== null && mode !== "memory" };
}

/**
 * The restore steps: pick a file, confirm, replace. `onRestored` runs when the data is replaced.
 * The Backup sheet and the error screen both use it.
 */
export function useRestore(onRestored: () => void) {
  const { restore } = useEngine();
  const [picked, setPicked] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RestoreFailure | null>(null);

  return {
    picked,
    busy,
    error,
    // Look at the file first: a file that is no backup never gets the "replaces what is here" question.
    async pick(file: File) {
      setError(null);
      if (!isSqlite(new Uint8Array(await file.slice(0, 16).arrayBuffer()))) return setError(restoreError(new NotABackup()));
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
        logUnexpected(e);
        setPicked(null);
        setError(restoreError(e));
      } finally {
        setBusy(false);
      }
    },
  };
}

/** The picker button of a restore. */
export function RestoreButton({ restore, isDisabled }: { restore: ReturnType<typeof useRestore>; isDisabled?: boolean }) {
  return (
    <FileTrigger onSelect={(files) => files?.[0] && restore.pick(files[0])}>
      <Button variant="secondary" isDisabled={isDisabled || restore.busy}>Restore from backup</Button>
    </FileTrigger>
  );
}

/** The question before a restore replaces the data. */
export function RestoreConfirm({ restore }: { restore: ReturnType<typeof useRestore> }) {
  // Also on the error screen, where the store did not say who is signed in.
  const everywhere = useSync().login !== null || keptLogin() !== null;
  return (
    <Sheet isOpen={restore.picked !== null} onClose={() => !restore.busy && restore.cancel()} title="Restore from backup?" alert>
      <div className="bk-form">
        <p className="bk-dialog-body">{everywhere ? "This replaces the decks on every device." : "This replaces what is here now."}</p>
        <div className="bk-dialog-actions is-danger">
          <Button variant="secondary" isDisabled={restore.busy} onPress={restore.cancel}>Cancel</Button>
          <Button isDisabled={restore.busy} onPress={() => void restore.confirm()}>{restore.busy ? "Restoring…" : "Restore"}</Button>
        </div>
      </div>
    </Sheet>
  );
}

/** The failed restore, as lines. */
export function RestoreError({ error }: { error: RestoreFailure | null }) {
  return error && (
    <div role="alert">
      <p className="bk-err">{error.title}</p>
      {error.line && <p className="bk-note">{error.line}</p>}
    </div>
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
  const { changed } = useBackupHint();
  return (
    <>
      <Sheet isOpen={isOpen && !restore.picked} onClose={() => { restore.clearError(); onClose(); }} title="Backup">
        <div className="bk-form">
          <p className="bk-dialog-body">{at ? `Last backup: ${backupTimeText(at)}.` : "No backup yet. A backup is one file with all your decks."}</p>
          <RestoreError error={restore.error} />
          {changed && <p className="bk-note">Changes since your last backup.</p>}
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
