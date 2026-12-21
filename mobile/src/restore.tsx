import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { isSqlite, NotABackup } from "../../app/src/engine";
import { restoreError, type RestoreFailure } from "../../app/src/shell/backup-text";
import { logUnexpected } from "../../app/src/shell/failed";
import { noteRestored } from "./backup-state";
import { useEngine } from "./engine-context";
import { pickFile } from "./files";
import { SheetText } from "./sheet";
import { font, useTheme } from "./theme";
import { useToast } from "./toast";
import { ButtonRow, Pill } from "./ui";

/** The restore steps: pick a file, confirm, replace. The Backup sheet and the error screen both use it. */
export function useRestore(onRestored: () => void) {
  const { restore } = useEngine();
  const toast = useToast();
  const [picked, setPicked] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RestoreFailure | null>(null);
  const picking = useRef(false);

  const fail = (e: unknown) => {
    logUnexpected(e);
    setError(restoreError(e));
  };

  return {
    picked,
    busy,
    error,
    // Look at the file first: a file that is no backup never gets the "replaces what is here" question.
    async pick() {
      if (picking.current) return;
      picking.current = true;
      setError(null);
      try {
        const file = await pickFile();
        if (!file) return;
        const bytes = await file.read();
        if (!isSqlite(bytes)) throw new NotABackup();
        setPicked(bytes);
      } catch (e) {
        fail(e);
      } finally {
        picking.current = false;
      }
    },
    clear() {
      setError(null);
      if (!busy) setPicked(null);
    },
    async confirm() {
      if (!picked || busy) return;
      setBusy(true);
      try {
        // The button shows "Restoring…" before the work starts.
        await new Promise((done) => setTimeout(done, 0));
        await restore(picked);
        noteRestored();
        setPicked(null);
        onRestored();
        toast("Backup restored.");
      } catch (e) {
        setPicked(null);
        fail(e);
      } finally {
        setBusy(false);
      }
    },
  };
}

export type Restore = ReturnType<typeof useRestore>;

/** The question before a restore replaces the data, as the body of a sheet. */
export function RestoreConfirm({ restore }: { restore: Restore }) {
  return (
    <>
      <SheetText>This replaces what is here now.</SheetText>
      <ButtonRow>
        <Pill primary={false} label="Cancel" disabled={restore.busy} onPress={restore.clear} style={{ flex: 1 }} />
        <Pill label={restore.busy ? "Restoring…" : "Restore"} disabled={restore.busy} onPress={() => void restore.confirm()} style={{ flex: 1 }} />
      </ButtonRow>
    </>
  );
}

export function RestoreErrorLines({ error }: { error: RestoreFailure | null }) {
  const { c, s } = useTheme();
  if (!error) return null;
  return (
    <View accessibilityRole="alert" style={{ gap: s.space1 }}>
      <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.dangerText }}>{error.title}</Text>
      {error.line && <Text style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMuted }}>{error.line}</Text>}
    </View>
  );
}
