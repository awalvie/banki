// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AlreadyHere } from "../engine";
import { ImportProvider, useImport, type ImportPhase } from "./import-context";

const change = vi.fn();
vi.mock("./engine-context", () => ({ useEngine: () => ({ change }) }));

let root: Root | null = null;
let now: ReturnType<typeof useImport>;
const Probe = () => {
  now = useImport();
  return null;
};
const phase = (): ImportPhase => now.phase;

afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.replaceChildren();
  change.mockReset();
});

describe("the import", () => {
  it("goes back to Ready when you cancel the 'already here' question", async () => {
    change.mockRejectedValue(new AlreadyHere("Norsk"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    root = createRoot(document.body.appendChild(document.createElement("div")));
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => root!.render(<ImportProvider><Probe /></ImportProvider>));
    await act(async () => now.start(new File([new Uint8Array(1)], "norsk.apkg")));
    expect(phase()).toMatchObject({ name: "here", deck: "Norsk" });
    await act(async () => now.reset());
    expect(phase()).toEqual({ name: "ready" });
  });

  it("hands a list file to the list screen, and imports nothing", async () => {
    root = createRoot(document.body.appendChild(document.createElement("div")));
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => root!.render(<ImportProvider><Probe /></ImportProvider>));
    const file = new File(["hus;house"], "words.CSV");
    // jsdom's File has no arrayBuffer.
    file.arrayBuffer = async () => new TextEncoder().encode("hus;house").buffer;
    await act(async () => now.start(file));
    expect(location.hash).toBe("#/import/list");
    expect(phase()).toEqual({ name: "ready" });
    expect(change).not.toHaveBeenCalled();
    await act(async () => now.start(file, undefined, 3));
    expect(location.hash).toBe("#/deck/3/import");
  });
});
