// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFreshCounts } from "./fresh";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const refresh = vi.fn(async () => undefined);
const Probe = () => {
  useFreshCounts(refresh);
  return null;
};
let root: Root;

const show = async (hidden: boolean) => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(hidden ? "hidden" : "visible");
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
};

beforeEach(async () => {
  vi.useFakeTimers();
  // 23:00 local: the study day turns at 4 am.
  vi.setSystemTime(new Date(2026, 11, 18, 23, 0));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Probe />));
  refresh.mockClear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the deck counts", () => {
  it("are read again when the page comes back into view", async () => {
    await show(true);
    expect(refresh).not.toHaveBeenCalled();
    await show(false);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("are read again when the study day turns at 4 am, and not at midnight", async () => {
    await act(async () => vi.advanceTimersByTimeAsync(4 * 3_600_000));
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(3_600_000 + 60_000));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("are read again after a sleep that ran past 4 am", async () => {
    vi.setSystemTime(new Date(2026, 11, 19, 9, 0));
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
