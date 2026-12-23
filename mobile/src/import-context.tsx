import { useRouter } from "expo-router";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { AlreadyHere, type ImportOptions, type ImportProgress, type ImportResult } from "../../app/src/engine";
import { logUnexpected } from "../../app/src/shell/failed";
import { useEngine } from "./engine-context";
import { pickFile } from "./files";

type Source = { name: string; read: () => Promise<Uint8Array> };

export type ImportPhase =
  | { name: "ready" }
  | { name: "working"; file: string; progress: ImportProgress | null }
  | { name: "failed"; error: string; message: string }
  /** The deck is in banki already. The sheet asks what to do with the file. */
  | { name: "here"; file: Source; deck: string };

type ImportState = {
  phase: ImportPhase;
  result: ImportResult | null;
  /** Opens the file picker, then imports what was picked. */
  choose: () => Promise<void>;
  /** The answer to "already here". */
  answer: (ifHere: NonNullable<ImportOptions["ifHere"]>) => void;
  cancel: () => void;
  /** Drops the result: its import was taken back. */
  forget: () => void;
  /** Clears a failure or the question. A running import goes on. */
  reset: () => void;
};

const Context = createContext<ImportState | null>(null);
export const useImport = () => useContext(Context)!;

/** The import runs on the screen's own thread. This lets a frame be drawn and a touch be heard. */
const pause = () => new Promise<void>((done) => setTimeout(done, 0));
const PAUSE_EVERY_MS = 50;

/** Runs the import. It lives above the screens, so it goes on when the Import screen is left. */
export function ImportProvider({ children }: { children: ReactNode }) {
  const { change } = useEngine();
  const router = useRouter();
  const [phase, setPhase] = useState<ImportPhase>({ name: "ready" });
  const [result, setResult] = useState<ImportResult | null>(null);
  const running = useRef<AbortController | null>(null);
  // Set the moment the import reports its write. From then on Cancel does nothing.
  const writing = useRef(false);

  const start = useCallback(
    async (file: Source, ifHere?: ImportOptions["ifHere"]) => {
      if (running.current) return;
      const abort = new AbortController();
      running.current = abort;
      writing.current = false;
      setPhase({ name: "working", file: file.name, progress: null });
      try {
        await pause();
        const bytes = await file.read();
        // The copy in the cache is gone now, so a second try reads from these bytes.
        const again: Source = { name: file.name, read: async () => bytes };
        abort.signal.throwIfAborted();
        let paused = 0;
        try {
          const done = await change((engine) =>
            engine.importApkg(bytes, {
              signal: abort.signal,
              ifHere,
              onProgress: async (progress) => {
                if (progress.step === "writing") writing.current = true;
                setPhase({ name: "working", file: file.name, progress });
                if (progress.step !== "writing" && Date.now() - paused < PAUSE_EVERY_MS) return;
                await pause();
                paused = Date.now();
              },
            }),
          );
          setResult(done);
          setPhase({ name: "ready" });
          router.dismissTo("/");
          router.push("/imported");
        } catch (e) {
          if (!(e instanceof AlreadyHere) || abort.signal.aborted) throw e;
          setPhase({ name: "here", file: again, deck: e.deck });
        }
      } catch (e) {
        logUnexpected(e);
        // A cancel is not a failure: the screen goes back to Ready.
        const error = e instanceof Error ? e : new Error(String(e));
        setPhase(abort.signal.aborted ? { name: "ready" } : { name: "failed", error: error.name, message: error.message });
      } finally {
        running.current = null;
      }
    },
    [change, router],
  );

  const picking = useRef(false);
  const choose = async () => {
    if (picking.current || running.current) return;
    picking.current = true;
    try {
      const file = await pickFile();
      if (file) void start(file);
    } catch (e) {
      console.error(e);
      setPhase({ name: "failed", error: "Error", message: "" });
    } finally {
      picking.current = false;
    }
  };

  const reset = useCallback(() => setPhase((p) => (p.name === "failed" || p.name === "here" ? { name: "ready" } : p)), []);

  const value: ImportState = {
    phase,
    result,
    choose,
    answer: (ifHere) => {
      if (phase.name === "here") void start(phase.file, ifHere);
    },
    cancel: () => {
      if (!writing.current) running.current?.abort();
    },
    reset,
    forget: () => setResult(null),
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
