import { useState } from "react";
import { Button as RACButton, FileTrigger } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { noteBackup } from "./backup-state";
import { useEngine } from "./engine-context";
import { backupFileName } from "./format";
import { go } from "./route";
import { Sheet } from "./Sheet";

/** Errors that have a line of their own. The engine's message is that line. Any other error shows the fallback. */
const OWN_LINE = ["NotABackup", "BackupTooNew", "BrokenBackup", "OutOfRoom", "StorageBlocked"];
const line = (e: unknown, fallback: string) => (e instanceof Error && OWN_LINE.includes(e.name) ? e.message : fallback);

/** Hands the bytes to the browser as a download. */
function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  // The click starts the download at once, so the URL can go.
  setTimeout(() => URL.revokeObjectURL(url));
}

/** The Backup sheet: save everything to one file, or restore from one. */
export function BackupDialog({ isOpen, onClose, onAbout }: { isOpen: boolean; onClose: () => void; onAbout: () => void }) {
  const { engine, change } = useEngine();
  const [busy, setBusy] = useState(false);
  /** The file waiting for the user to confirm. */
  const [picked, setPicked] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!engine || busy) return;
    setBusy(true);
    try {
      download(await engine.backup(), backupFileName(Date.now()));
      noteBackup();
      onClose();
      toast("Backup saved.");
    } catch (e) {
      console.error(e);
      toast.error(line(e, "banki couldn't make the backup."), { action: { label: "Try again", onClick: () => void save() } });
    } finally {
      setBusy(false);
    }
  };

  const restore = async (file: File) => {
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await change((engine) => engine.restore(bytes));
      noteBackup();
      setPicked(null);
      onClose();
      go({ name: "decks" });
      toast("Backup restored.");
    } catch (e) {
      console.error(e);
      setPicked(null);
      setError(line(e, "banki couldn't restore that backup."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet isOpen={isOpen && !picked} onClose={() => { setError(null); onClose(); }} title="Backup">
        <div className="bk-form">
          <p className="bk-dialog-body">Your decks live in this browser. Keep a backup.</p>
          {error && <p className="bk-err" role="alert">{error}</p>}
          <div className="bk-dialog-actions is-stack">
            <Button isDisabled={!engine || busy} onPress={() => void save()}>Back up everything</Button>
            <FileTrigger onSelect={(files) => { setError(null); if (files?.[0]) setPicked(files[0]); }}>
              <Button variant="secondary" isDisabled={!engine || busy}>Restore from backup</Button>
            </FileTrigger>
          </div>
          <p className="bk-about-line">
            <RACButton className="bk-textlink" onPress={onAbout}>About banki</RACButton>
          </p>
        </div>
      </Sheet>
      <Sheet isOpen={picked !== null} onClose={() => !busy && setPicked(null)} title="Restore from backup?" alert>
        <div className="bk-form">
          <p className="bk-dialog-body">This replaces what is here now.</p>
          <div className="bk-dialog-actions is-danger">
            <Button variant="secondary" autoFocus isDisabled={busy} onPress={() => setPicked(null)}>Cancel</Button>
            <Button isDisabled={busy} onPress={() => picked && void restore(picked)}>{busy ? "Restoring…" : "Restore"}</Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
