import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AlreadyHere, type ImportOptions, type ImportProgress, type ImportResult } from "../engine";
import { useEngine } from "./engine-context";
import { logUnexpected } from "./failed";
import { keepOnDevice } from "./keep-on-device";
import { isListFile, openListFile } from "./list-draft";
import { go, parseRoute, replace } from "./route";

export type ImportPhase =
  | { name: "ready" }
  | { name: "working"; file: string; progress: ImportProgress | null }
  /** `error` is the name of the error (`NotAnAnkiDeck`, `AlreadyHere` ...), `message` its text. */
  | { name: "failed"; error: string; message: string; /** The deck the file was for. */ into?: number }
  /** The deck is in banki already. The dialog asks what to do with `file`. */
  | { name: "here"; file: File; deck: string }
  /** The cards go in a deck that is here. The person sees them first, and nothing is saved before `confirm`. */
  | { name: "check"; file: File; ifHere?: ImportOptions["ifHere"]; into?: number; found: ImportResult };

type ImportState = {
  phase: ImportPhase;
  /** What the last import brought in. null until one is done. */
  result: (ImportResult & { keptBoth?: boolean }) | null;
  /** `into`: the deck the cards go in. Not set: the decks of the file. */
  start: (file: File, ifHere?: ImportOptions["ifHere"], into?: number) => void;
  /** Imports the file of the `check` phase. */
  confirm: () => void;
  cancel: () => void;
  /** Clears a failure and goes back to Ready. Also Cancel in the "already here" dialog and of the check. */
  reset: () => void;
  /** Lets go of the result, when its import was taken back. */
  forget: () => void;
};

const ImportContext = createContext<ImportState | null>(null);

export const useImport = () => {
  const value = useContext(ImportContext);
  if (!value) throw new Error("useImport needs an ImportProvider");
  return value;
};

const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;

/**
 * Runs the import. It lives above the screens, so a file dropped on any screen starts it
 * and the Import screen shows how far it got.
 */
export function ImportProvider({ children }: { children: ReactNode }) {
  const { change, engine } = useEngine();
  const [phase, setPhase] = useState<ImportPhase>({ name: "ready" });
  const [result, setResult] = useState<(ImportResult & { keptBoth?: boolean }) | null>(null);
  const running = useRef<AbortController | null>(null);
  // Set the moment the import reports its write. From then on Cancel does nothing.
  const writing = useRef(false);

  const run = useCallback(
    async (file: File, ifHere?: ImportOptions["ifHere"], into?: number, sure = false) => {
      if (running.current) return;
      // A list is read on its own screen, where you see it before anything is saved.
      if (isListFile(file.name)) {
        await openListFile(file);
        return go({ name: "list", deck: into });
      }
      const abort = new AbortController();
      running.current = abort;
      writing.current = false;
      setPhase({ name: "working", file: file.name, progress: null });
      go({ name: "import" });
      keepOnDevice();
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const options: ImportOptions = {
          signal: abort.signal,
          ifHere,
          into,
          onProgress: (progress) => {
            if (progress.step === "writing") writing.current = true;
            setPhase((p) => (p.name === "working" ? { ...p, progress } : p));
          },
        };
        // The file is read again after the check: the decks can change while it is on the screen.
        if (!sure && engine && (ifHere === "update" || into !== undefined)) {
          const found = await engine.lookApkg(bytes, options);
          abort.signal.throwIfAborted();
          return setPhase({ name: "check", file, ifHere, into, found });
        }
        const done = await change((engine) => engine.importApkg(bytes, options));
        setResult({ ...done, keptBoth: ifHere === "keepBoth" });
        setPhase({ name: "ready" });
        replace({ name: "imported" });
      } catch (e) {
        logUnexpected(e);
        // A cancel is not a failure: the screen goes back to Ready.
        const error = e instanceof Error ? e : new Error(String(e));
        if (abort.signal.aborted) setPhase({ name: "ready" });
        else if (error instanceof AlreadyHere) setPhase({ name: "here", file, deck: error.deck });
        else setPhase({ name: "failed", error: error.name, message: error.message, into });
      } finally {
        running.current = null;
      }
    },
    [change, engine],
  );
  const start = useCallback((file: File, ifHere?: ImportOptions["ifHere"], into?: number) => void run(file, ifHere, into), [run]);

  // A failure or a question is cleared: a running import goes on when the screen is left.
  const reset = useCallback(() => setPhase((p) => (p.name === "failed" || p.name === "here" || p.name === "check" ? { name: "ready" } : p)), []);

  // A file dropped anywhere on the app starts an import. The Import screen's own drop zone handles its drop first.
  useEffect(() => {
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      const file = e.dataTransfer?.files[0];
      if (e.defaultPrevented || !hasFiles(e) || !file) return;
      e.preventDefault();
      // On the import of a deck, and for a list on a deck's own page, the cards are for that deck.
      const route = parseRoute(location.hash);
      start(file, undefined, route.name === "list" ? route.deck : route.name === "deck" && isListFile(file.name) ? route.id : undefined);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [start]);

  const value: ImportState = {
    phase,
    result,
    start,
    confirm: () => {
      if (phase.name === "check") void run(phase.file, phase.ifHere, phase.into, true);
    },
    cancel: () => {
      if (!writing.current) running.current?.abort();
    },
    reset,
    forget: useCallback(() => setResult(null), []),
  };
  return <ImportContext.Provider value={value}>{children}</ImportContext.Provider>;
}
