/**
 * wa-sqlite's IndexedDB file system takes `navigator.locks`, which only exists in a secure context. On plain
 * `http` it is missing, so this adds a small stand-in. It locks inside one worker only. Two tabs on the same
 * plain-http origin do not lock each other out, so keep to one tab there.
 */
type Held = { mode: string };
type Waiter = { mode: string; grant: () => void };

export function installLocks(): void {
  const scope = globalThis as { navigator?: { locks?: unknown } };
  if (!scope.navigator || scope.navigator.locks) return;
  const held = new Map<string, Held[]>();
  const waiting = new Map<string, Waiter[]>();
  const free = (name: string, mode: string) => {
    const now = held.get(name) ?? [];
    return mode === "shared" ? now.every((h) => h.mode === "shared") : now.length === 0;
  };
  const drain = (name: string) => {
    const queue = waiting.get(name) ?? [];
    while (queue.length && free(name, queue[0].mode)) queue.shift()!.grant();
  };
  const request = async (name: string, a: unknown, b?: unknown) => {
    const options = (typeof a === "function" ? {} : a) as { mode?: string; ifAvailable?: boolean; signal?: AbortSignal };
    const callback = (typeof a === "function" ? a : b) as (lock: unknown) => unknown;
    const mode = options.mode ?? "exclusive";
    const queue = waiting.get(name) ?? [];
    waiting.set(name, queue);
    const entry = { mode };
    const take = () => held.set(name, [...(held.get(name) ?? []), entry]);
    if (free(name, mode) && queue.length === 0) take();
    else {
      if (options.ifAvailable) return callback(null);
      await new Promise<void>((grant, reject) => {
        const waiter: Waiter = { mode, grant: () => { take(); grant(); } };
        queue.push(waiter);
        options.signal?.addEventListener("abort", () => {
          queue.splice(queue.indexOf(waiter), 1);
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    }
    try {
      return await callback({ name, mode });
    } finally {
      held.set(name, (held.get(name) ?? []).filter((h) => h !== entry));
      drain(name);
    }
  };
  const query = async () => ({ held: [...held].flatMap(([name, list]) => list.map((h) => ({ name, mode: h.mode }))), pending: [] });
  Object.defineProperty(scope.navigator, "locks", { value: { request, query }, configurable: true });
}
