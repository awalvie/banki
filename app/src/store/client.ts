import type { Store } from "../engine/store";
import type { Reply, Request, StoreMode } from "./protocol";
import BankiWorker from "./worker?worker&inline";

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

/** The store from the main thread. SQLite runs in a Web Worker. */
export async function openAppStore(): Promise<{ store: Store; mode: StoreMode }> {
  const worker = new BankiWorker();
  let next = 0;
  const waiting = new Map<number, { ok: (r: Reply & { ok: true }) => void; fail: (e: Error) => void }>();

  worker.onmessage = (e: MessageEvent<Reply>) => {
    const w = waiting.get(e.data.id);
    waiting.delete(e.data.id);
    if (!w) return;
    if (e.data.ok) w.ok(e.data);
    else w.fail(new Error(e.data.error));
  };

  const call = (req: DistributiveOmit<Request, "id">) =>
    new Promise<Reply & { ok: true }>((ok, fail) => {
      const id = ++next;
      waiting.set(id, { ok, fail });
      worker.postMessage({ ...req, id });
    });

  const { mode } = await call({ op: "open" });
  const store: Store = {
    async run(sql, params) {
      await call({ op: "run", sql, params });
    },
    async all<T>(sql: string, params?: Parameters<Store["all"]>[1]) {
      return ((await call({ op: "all", sql, params })).rows ?? []) as T[];
    },
  };
  return { store, mode: mode! };
}
