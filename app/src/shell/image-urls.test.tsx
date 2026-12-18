// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MediaFile } from "../engine";
import { useImageUrls } from "./image-urls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const file: MediaFile = { bytes: new Uint8Array([1]), type: "image/png" };
const media = async (names: string[]) => new Map(names.map((n) => [n, file]));

let made: string[];
let revoked: string[];
let shown: Map<string, string>;
let loaded: boolean;
beforeEach(() => {
  made = [];
  revoked = [];
  URL.createObjectURL = () => (made.push(`blob:${made.length + 1}`), made.at(-1)!);
  URL.revokeObjectURL = (url) => void revoked.push(url);
});
afterEach(() => document.body.replaceChildren());

function Probe({ names }: { names: string[] }) {
  ({ urls: shown, loaded } = useImageUrls(names, media));
  return null;
}

const mount = async (names: string[]) => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Probe names={names} />));
  return { root, show: (next: string[]) => act(async () => root.render(<Probe names={next} />)) };
};

describe("useImageUrls", () => {
  it("makes a URL for each stored name", async () => {
    await mount(["a.png", "b.png"]);
    expect([...shown.keys()]).toEqual(["a.png", "b.png"]);
    expect(revoked).toEqual([]);
  });

  it("says loaded once the store has answered for the names", async () => {
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    await act(async () => { root.render(<Probe names={["a.png"]} />); });
    expect(loaded).toBe(true);
    await act(async () => { root.render(<Probe names={["b.png"]} />); });
    expect(loaded).toBe(true);
  });

  it("frees the old URLs only once the new ones are shown", async () => {
    const { show } = await mount(["a.png"]);
    const old = shown.get("a.png");
    await show(["b.png"]);
    expect(shown.get("b.png")).toBeDefined();
    expect(revoked).toEqual([old]);
  });

  it("does not make new URLs when the names stay the same", async () => {
    const { show } = await mount(["a.png"]);
    await show(["a.png"]);
    expect(made).toHaveLength(1);
    expect(revoked).toEqual([]);
  });

  it("frees every URL when the screen goes", async () => {
    const { root } = await mount(["a.png"]);
    await act(async () => root.unmount());
    expect(revoked).toEqual(made);
  });
});
