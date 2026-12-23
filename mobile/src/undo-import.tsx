import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import type { ImportMade } from "../../app/src/engine";
import { failedLine } from "../../app/src/shell/failed";
import { UNDO_IMPORT } from "../../app/src/shell/import-text";
import { useEngine } from "./engine-context";
import { TextAction } from "./field";
import { useImport } from "./import-context";
import { useToast } from "./toast";

/** "Undo import", while no card of the import was reviewed (app/src/shell/import.tsx). Decks follows. */
export function UndoImport({ made }: { made: ImportMade }) {
  const { engine, change, decks } = useEngine();
  const { forget } = useImport();
  const router = useRouter();
  const toast = useToast();
  const [can, setCan] = useState(false);
  const [busy, setBusy] = useState(false);
  // `decks` is read again after a review, so the offer goes then.
  useEffect(() => {
    if (!engine) return;
    let live = true;
    engine.canUndoImport(made).then((yes) => live && setCan(yes), (e) => console.error(e));
    return () => void (live = false);
  }, [engine, made, decks]);
  if (!can) return null;

  const undo = async () => {
    setBusy(true);
    try {
      if (await change((e) => e.undoImport(made))) {
        toast(UNDO_IMPORT.done);
        router.dismissTo("/");
        forget();
      } else toast(UNDO_IMPORT.reviewed);
    } catch (e) {
      console.error(e);
      toast(failedLine(e, UNDO_IMPORT.failed));
    }
    setBusy(false);
  };
  return (
    <View style={{ alignItems: "center" }}>
      <TextAction label={busy ? UNDO_IMPORT.busy : UNDO_IMPORT.label} disabled={busy} onPress={() => void undo()} />
    </View>
  );
}
