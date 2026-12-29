import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Offline, SignedOut, WrongFormat } from "../engine/sync/api";
import { CHANGE_MS, EACH_MS, FIRST_RETRY_MS, MOST_RETRY_MS, syncTimer, throttle, type TimerState } from "./sync-timing";

beforeEach(() => vi.useFakeTimers({ now: Date.UTC(2026, 11, 29, 12) }));
afterEach(() => vi.useRealTimers());

const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

/** A timer whose syncs the test ends by hand, or by `answer`. */
function setup() {
  const calls: { sendOnly: boolean; signal: AbortSignal; end: (e?: unknown) => void }[] = [];
  let state: TimerState | undefined;
  const page = { visible: true };
  const made = {
    fail: null as unknown,
    auto: true,
  };
  const timer = syncTimer({
    visible: () => page.visible,
    onState: (s) => (state = s),
    sync: ({ sendOnly, signal }) =>
      new Promise<void>((resolve, reject) => {
        const end = (e?: unknown) => (e ? reject(e) : resolve());
        calls.push({ sendOnly, signal, end });
        signal.addEventListener("abort", () => reject(signal.reason));
        if (made.auto) end(made.fail);
      }),
  });
  return { timer, calls, page, made, state: () => state! };
}

describe("when to sync", () => {
  test("at the start, then each minute while the page is in view", async () => {
    const { timer, calls, page, state } = setup();
    timer.start();
    await pass();
    expect(calls).toHaveLength(1);
    expect(state().syncedAt).toBe(Date.now());
    await pass(EACH_MS);
    expect(calls).toHaveLength(2);
    page.visible = false;
    await pass(EACH_MS * 3);
    expect(calls).toHaveLength(2);
  });

  test("a few seconds after the last change", async () => {
    const { timer, calls } = setup();
    timer.start();
    await pass();
    timer.changed();
    await pass(CHANGE_MS - 1);
    timer.changed();
    await pass(CHANGE_MS - 1);
    expect(calls).toHaveLength(1);
    await pass(1);
    expect(calls).toHaveLength(2);
  });

  test("one at a time: what comes while one runs gives one more", async () => {
    const { timer, calls, made } = setup();
    made.auto = false;
    timer.start();
    timer.wake();
    timer.wake();
    expect(calls).toHaveLength(1);
    calls[0]!.end();
    await pass();
    expect(calls).toHaveLength(2);
    calls[1]!.end();
    await pass();
    expect(calls).toHaveLength(2);
  });

  test("waits longer after each failure, and a change does not hurry it", async () => {
    const { timer, calls, made, state } = setup();
    made.fail = new Offline();
    timer.start();
    await pass();
    expect(state().problem).toBe("offline");
    for (let n = 0; n < 4; n++) {
      timer.changed();
      await pass(FIRST_RETRY_MS * 2 ** n - 1);
      expect(calls).toHaveLength(n + 1);
      await pass(1);
      expect(calls).toHaveLength(n + 2);
    }
    for (let n = 0; n < 10; n++) await pass(MOST_RETRY_MS);
    const before = calls.length;
    await pass(MOST_RETRY_MS);
    expect(calls).toHaveLength(before + 1);
    // The network is back: at once, and well again.
    made.fail = null;
    timer.wake();
    await pass();
    expect(state().problem).toBeNull();
  });

  test("a session that ended, or an old banki, stops it", async () => {
    for (const [error, problem] of [[new SignedOut(), "signed-out"], [new WrongFormat(), "reload"]] as const) {
      const { timer, calls, made, state } = setup();
      made.fail = error;
      timer.start();
      await pass();
      timer.changed();
      timer.wake();
      await pass(EACH_MS * 10);
      expect(calls).toHaveLength(1);
      expect(state().problem).toBe(problem);
    }
  });

  test("a review stops a full sync, only sends, and takes rows in when it ends", async () => {
    const { timer, calls, made, state } = setup();
    made.auto = false;
    timer.start();
    timer.hold(true);
    expect(calls[0]!.signal.aborted).toBe(true);
    await pass();
    expect(calls[1]!.sendOnly).toBe(true);
    calls[1]!.end();
    await pass();
    expect(state().problem).toBeNull();
    expect(state().syncedAt).toBeNull();
    timer.changed();
    await pass(CHANGE_MS);
    expect(calls[2]!.sendOnly).toBe(true);
    calls[2]!.end();
    await pass();
    timer.hold(false);
    expect(calls[3]!.sendOnly).toBe(false);
  });

  test("a page that hides sends at once", async () => {
    const { timer, calls } = setup();
    timer.start();
    await pass();
    timer.changed();
    timer.hidden();
    expect(calls[1]!.sendOnly).toBe(true);
    await pass(CHANGE_MS);
    expect(calls).toHaveLength(2);
  });

  test("after stop, nothing runs", async () => {
    const { timer, calls } = setup();
    timer.start();
    await pass();
    timer.stop();
    timer.changed();
    timer.wake();
    timer.hidden();
    await pass(EACH_MS * 2);
    expect(calls).toHaveLength(1);
  });
});

test("many signals in a row give one call a second at most, and the last one is not lost", async () => {
  const run = vi.fn();
  const soon = throttle(run, 1000);
  for (let i = 0; i < 50; i++) {
    soon();
    await pass(10);
  }
  expect(run).toHaveBeenCalledTimes(1);
  await pass(500);
  expect(run).toHaveBeenCalledTimes(2);
  await pass(5000);
  expect(run).toHaveBeenCalledTimes(2);
});
