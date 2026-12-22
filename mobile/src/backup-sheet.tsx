import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { failedLine } from "../../app/src/shell/failed";
import { backupFileName, backupTimeText } from "../../app/src/shell/format";
import { noteBackup, useBackupState } from "./backup-state";
import { Busy, painted } from "./busy";
import { useEngine } from "./engine-context";
import { saveFile } from "./files";
import { RestoreConfirm, RestoreErrorLines, useRestore } from "./restore";
import { Sheet, SheetText } from "./sheet";
import { useTheme } from "./theme";
import { useToast } from "./toast";
import { Pill } from "./ui";

/** The Backup sheet: save everything to one file, or restore from one. */
export function BackupSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { s } = useTheme();
  const router = useRouter();
  const { engine, status } = useEngine();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const { at, state } = useBackupState();
  const restore = useRestore(() => {
    onClose();
    router.dismissTo("/");
  });

  const save = async () => {
    if (!engine || saving) return;
    setSaving(true);
    try {
      const now = Date.now();
      await painted();
      // Only a saved file counts: a closed dialog changes nothing.
      if (!(await saveFile(backupFileName(now), await engine.backup()))) return;
      noteBackup(now);
      onClose();
      toast("Backup saved.");
    } catch (e) {
      console.error(e);
      onClose();
      toast(failedLine(e, "banki couldn't make the backup."), { label: "Try again", onPress: () => void save() });
    } finally {
      setSaving(false);
    }
  };

  const busy = saving || restore.busy;
  const close = () => {
    if (busy) return;
    restore.clear();
    onClose();
  };
  return (
    <Sheet open={open} title={restore.picked ? "Restore from backup?" : "Backup"} onClose={close}>
      {saving ? (
        <Busy line="Backing up…" />
      ) : restore.picked ? (
        <RestoreConfirm restore={restore} />
      ) : (
        <>
          <SheetText>{at ? `Last backup: ${backupTimeText(at)}.` : "No backup yet. A backup is one file with all your decks."}</SheetText>
          <RestoreErrorLines error={restore.error} />
          {state === "changed" && <SheetText>Changes since your last backup.</SheetText>}
          <View style={{ gap: s.space3, marginTop: s.space2 }}>
            <Pill label="Back up everything" disabled={!engine || busy} onPress={() => void save()} />
            <Pill primary={false} label="Restore from backup" disabled={status === "loading" || busy} onPress={() => void restore.pick()} />
          </View>
        </>
      )}
    </Sheet>
  );
}
