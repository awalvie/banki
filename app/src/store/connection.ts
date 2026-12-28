import { AlreadyHere, type Backup, type Exporter, type Importer, type ImportProgress } from "../engine";
import type { Store } from "../engine/store";
import { StoreLocked } from "./disk";
import type { Stray } from "./stray";
import type { Answers, Reply, Request, StoreMode } from "./protocol";

/** The part of a Web Worker the page uses, so a test can stand in for one. */
export interface WorkerLike {
  onmessage: ((e: MessageEvent<Reply>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror: ((e: MessageEvent) => void) | null;
  postMessage(message: Request, transfer?: Transferable[]): void;
  terminate(): void;
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
type Ask<Op extends Request["op"]> = DistributiveOmit<Extract<Request, { op: Op }>, "id">;

interface CallOptions {
  /** What the request moves to the worker instead of copying. */
  transfer?: Transferable[];
  progress?: (progress: ImportProgress) => void | Promise<void>;
  /** Called with the request's id once it is sent. */
  onSent?: (id: number) => void;
}

/** The store and the importer, talking to a worker. SQLite runs there, so the page stays free. */
export async function connect(worker: WorkerLike): Promise<{ store: Store; mode: StoreMode; importer: Importer; backup: Backup; exporter: Exporter; stray: Stray | null; onLost: (run: () => void) => void; check: () => void }> {
  let next = 0;
  const waiting = new Map<number, { ok: (value: Answers[keyof Answers]) => void; fail: (e: Error) => void; progress?: CallOptions["progress"] }>();

  let lost = false;
  const watchers: (() => void)[] = [];

  worker.onmessage = (e) => {
    const reply = e.data;
    if ("lost" in reply) {
      // Another tab has the decks: every call, now and later, says so.
      lost = true;
      worker.terminate();
      failAll(new StoreLocked());
      return watchers.splice(0).forEach((run) => run());
    }
    const w = waiting.get(reply.id);
    if (!w) return;
    if ("progress" in reply) return void w.progress?.(reply.progress);
    waiting.delete(reply.id);
    if (reply.ok) w.ok(reply.value);
    else w.fail(reply.error.deck !== undefined ? new AlreadyHere(reply.error.deck) : Object.assign(new Error(reply.error.message), { name: reply.error.name }));
  };

  // If the worker dies or sends something we cannot read, no call may wait for ever.
  let dead: Error | null = null;
  const failAll = (error: Error) => {
    dead = error;
    for (const w of waiting.values()) w.fail(error);
    waiting.clear();
  };
  worker.onerror = (e) => failAll(new Error(e.message || "The database worker failed."));
  worker.onmessageerror = () => failAll(new Error("The database worker sent a message that could not be read."));

  const call = <Op extends keyof Answers>(req: Ask<Op>, { transfer = [], progress, onSent }: CallOptions = {}) =>
    new Promise<Answers[Op]>((ok, fail) => {
      if (dead) return fail(dead);
      const id = ++next;
      waiting.set(id, { ok: ok as (value: Answers[keyof Answers]) => void, fail, progress });
      worker.postMessage({ ...req, id } as Request, transfer);
      onSent?.(id);
    });
  /** A message that gets no reply. */
  const tell = (req: Ask<"cancel" | "go" | "check">) => worker.postMessage({ ...req, id: ++next } as Request);

  const mode = await call<"open">({ op: "open" });
  const store: Store = {
    run: (sql, params) => call<"run">({ op: "run", sql, params }),
    async all<T>(sql: string, params?: Parameters<Store["all"]>[1]) {
      return (await call<"all">({ op: "all", sql, params })) as T[];
    },
    batch: (statements) => call<"batch">({ op: "batch", statements }),
    async close() {
      worker.terminate();
      failAll(new Error("The store is closed."));
    },
  };

  const importer: Importer = async (bytes, { onProgress, signal, ifHere, into, look }) => {
    signal?.throwIfAborted();
    let target = 0;
    const cancel = () => tell({ op: "cancel", target });
    // Until the worker says `writing` and gets its go, a cancel stops the import.
    const progress: CallOptions["progress"] = async (p) => {
      await onProgress?.(p);
      if (p.step !== "writing" || signal?.aborted) return;
      signal?.removeEventListener("abort", cancel);
      tell({ op: "go", target });
    };
    const onSent = (id: number) => {
      target = id;
      signal?.addEventListener("abort", cancel, { once: true });
    };
    try {
      return await call<"import">({ op: "import", bytes, ifHere, into, look }, { transfer: [bytes.buffer], progress, onSent });
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  };
  const backup: Backup = {
    create: () => call<"backup">({ op: "backup" }),
    restore: (bytes) => call<"restore">({ op: "restore", bytes }, { transfer: [bytes.buffer] }),
  };
  const exporter: Exporter = (deckId) => call<"export">({ op: "export", deckId });
  const stray: Stray | null = (await call<"stray">({ op: "stray" }))
    ? { file: () => call<"strayFile">({ op: "strayFile" }), saved: () => call<"straySaved">({ op: "straySaved" }) }
    : null;
  /** `run` once this tab loses the decks to another one, at once if it has. */
  const onLost = (run: () => void) => (lost ? run() : void watchers.push(run));
  return { store, mode, importer, backup, exporter, stray, onLost, check: () => tell({ op: "check" }) };
}
