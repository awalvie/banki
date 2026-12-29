/*
 * When to sync (ADR 0018, "When"). One sync at a time. A few seconds after the last change, each minute while the
 * page is in view, and when it comes back. A failure makes the next try wait longer. While the screen holds what
 * comes in (a review, an open card editor), banki only sends, and gets pictures and sound.
 */
import { Offline, SignedOut, WrongFormat } from "../engine/sync/api";

export const CHANGE_MS = 3000;
export const EACH_MS = 60_000;
export const FIRST_RETRY_MS = 5000;
export const MOST_RETRY_MS = 5 * 60_000;

/** `signed-out` and `reload` stop the timer: only the person can fix them. */
export type Problem = "offline" | "failed" | "signed-out" | "reload";

export type TimerState = {
  busy: boolean;
  problem: Problem | null;
  /** When the last full sync ended well (ms), or null. */
  syncedAt: number | null;
};

export const IDLE: TimerState = { busy: false, problem: null, syncedAt: null };

const problemOf = (e: unknown): Problem => (e instanceof SignedOut ? "signed-out" : e instanceof WrongFormat ? "reload" : e instanceof Offline ? "offline" : "failed");

type Options = {
  sync: (options: { sendOnly: boolean; signal: AbortSignal }) => Promise<unknown>;
  visible: () => boolean;
  onState: (state: TimerState) => void;
};

export function syncTimer({ sync, visible, onState }: Options) {
  let on = false;
  let held = false;
  let running: { abort: AbortController; sendOnly: boolean } | null = null;
  /** A reason to sync came while one ran. */
  let again = false;
  let failures = 0;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let each: ReturnType<typeof setInterval> | undefined;
  let state = IDLE;

  const set = (change: Partial<TimerState>) => {
    state = { ...state, ...change };
    onState(state);
  };

  const clear = () => {
    clearTimeout(debounce);
    clearTimeout(retry);
    debounce = retry = undefined;
  };

  async function run(sendOnly = false): Promise<void> {
    if (!on) return;
    if (running) {
      again = true;
      return;
    }
    clear();
    const mine = { abort: new AbortController(), sendOnly: sendOnly || held };
    running = mine;
    set({ busy: true });
    try {
      await sync({ sendOnly: mine.sendOnly, signal: mine.abort.signal });
      if (running !== mine) return;
      failures = 0;
      set({ problem: null, ...(!mine.sendOnly && !mine.abort.signal.aborted && { syncedAt: Date.now() }) });
    } catch (e) {
      if (running !== mine) return;
      // Stopped on purpose: not a failure.
      if (!mine.abort.signal.aborted) {
        const problem = problemOf(e);
        set({ problem });
        if (problem === "signed-out" || problem === "reload") stop();
        else retry = setTimeout(() => void run(), Math.min(FIRST_RETRY_MS * 2 ** failures++, MOST_RETRY_MS));
      }
    }
    if (running !== mine) return;
    running = null;
    set({ busy: false });
    if (on && again && !retry) {
      again = false;
      void run();
    }
  }

  function stop() {
    on = false;
    again = false;
    clear();
    clearInterval(each);
    running?.abort.abort();
    running = null;
    set({ busy: false });
  }

  return {
    /** Starts, with a sync at once. Also after a new sign in. */
    start() {
      stop();
      on = true;
      failures = 0;
      set(IDLE);
      each = setInterval(() => {
        if (visible() && !retry && !running) void run();
      }, EACH_MS);
      void run();
    },
    stop,
    /** Something changed here. */
    changed() {
      // After a failure, the next try is already set, and it takes this change too.
      if (!on || retry) return;
      clearTimeout(debounce);
      debounce = setTimeout(() => void run(), CHANGE_MS);
    },
    /** The page is back, the network is back, or the person asks. */
    wake() {
      failures = 0;
      void run();
    },
    /** The page goes out of view: send now, it may not come back. */
    hidden() {
      if (running) again ||= debounce !== undefined;
      else void run(true);
    },
    /** While `hold`, nothing comes in. A full sync that runs is stopped. */
    hold(hold: boolean) {
      if (hold === held) return;
      held = hold;
      if (!on) return;
      if (hold) {
        if (running && !running.sendOnly) {
          again = true;
          running.abort.abort();
        }
      } else {
        failures = 0;
        void run();
      }
    },
  };
}

export type SyncTimer = ReturnType<typeof syncTimer>;

/** Calls `run` at once, then at most one time in each `ms`, however many calls come. */
export function throttle(run: () => void, ms = 1000) {
  let wait: ReturnType<typeof setTimeout> | undefined;
  let missed = false;
  const open = () => {
    wait = undefined;
    if (missed) call();
  };
  const call = () => {
    if (wait !== undefined) {
      missed = true;
      return;
    }
    missed = false;
    wait = setTimeout(open, ms);
    run();
  };
  return call;
}
