import { AlreadyHere, type Backup, type Exporter, type Importer } from "../engine";
import type { Store } from "../engine/store";
import { StoreLocked } from "./disk";
import type { Stray } from "./stray";
import type { WorkerTab } from "./tab-lock";
import type { Answers, Reply, Request, StoreMode } from "./protocol";

export interface Backend {
  store: Store;
  mode: StoreMode;
  importer: Importer;
  backup: Backup;
  exporter: Exporter;
  stray?: Stray | null;
}

/**
 * What the worker does with a message. `post` sends a reply to the page. It has no worker code in it,
 * so a test can run it beside the client. With a `tab`, no answer goes out once another tab has the decks.
 */
export function createHandler(ready: Promise<Backend>, post: (reply: Reply, transfer?: Transferable[]) => void, tab?: WorkerTab | null) {
  /** The imports that are running, so a cancel can find them. */
  const imports = new Map<number, AbortController>();
  /** The imports that said `writing` and wait for the page to say go. */
  const waiting = new Map<number, () => void>();

  /** Waits for the page's go. A cancel that comes first stops the import instead. */
  const goAhead = (id: number, signal: AbortSignal) =>
    new Promise<void>((ok, fail) => {
      waiting.set(id, ok);
      signal.addEventListener("abort", () => fail(signal.reason), { once: true });
    });

  const answer = async (msg: Exclude<Request, { op: "cancel" | "go" | "check" }>, cancel: AbortController): Promise<Answers[keyof Answers]> => {
    const { store, mode, importer, backup, exporter, stray } = await ready;
    switch (msg.op) {
      case "open": return mode;
      case "run": return store.run(msg.sql, msg.params);
      case "all": return store.all(msg.sql, msg.params);
      case "batch": return store.batch(msg.statements);
      case "backup": return backup.create();
      case "restore": return backup.restore(msg.bytes);
      case "export": return exporter(msg.deckId);
      case "stray": return !!stray;
      case "strayFile": return stray!.file();
      case "straySaved": return stray!.saved();
      case "import":
        return importer(msg.bytes, {
          signal: cancel.signal,
          ifHere: msg.ifHere,
          into: msg.into,
          look: msg.look,
          onProgress: async (progress) => {
            post({ id: msg.id, progress });
            if (progress.step === "writing") await goAhead(msg.id, cancel.signal);
          },
        });
    }
  };

  /** Throws `StoreLocked` when this tab lost the decks, so that nothing is reported as saved or read as current. */
  const stillHere = async () => {
    if (tab && !(await tab.check())) throw new StoreLocked();
  };

  return async (msg: Request) => {
    if (msg.op === "check") return void tab?.check().catch(() => undefined);
    if (msg.op === "cancel") return imports.get(msg.target)?.abort();
    if (msg.op === "go") return waiting.get(msg.target)?.();
    // Known before the store is ready, so a cancel that comes early still finds it.
    const cancel = new AbortController();
    if (msg.op === "import") imports.set(msg.id, cancel);
    let reply: Reply;
    try {
      const value = await answer(msg, cancel);
      await stillHere();
      reply = { id: msg.id, ok: true, value };
    } catch (err) {
      // A tab that lost the decks fails in odd ways. It has one thing to say.
      const e = tab?.lost ? new StoreLocked() : err instanceof Error ? err : new Error(String(err));
      reply = { id: msg.id, ok: false, error: { name: e.name, message: e.message, deck: e instanceof AlreadyHere ? e.deck : undefined } };
    }
    imports.delete(msg.id);
    waiting.delete(msg.id);
    // The backup or export file moves to the page, not copied.
    post(reply, reply.ok && (msg.op === "backup" || msg.op === "export" || msg.op === "strayFile") ? [(reply.value as Uint8Array).buffer as ArrayBuffer] : undefined);
  };
}
