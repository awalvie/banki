// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canRecord, createRecorder, wavFile, type Recording } from "./recorder";

let stopped = 0;
let asked = 0;
let answer: () => Promise<unknown>;
const stream = { getTracks: () => [{ stop: () => stopped++ }] };

class FakeRecorder extends EventTarget {
  static types = ["audio/ogg;codecs=opus", "audio/webm"];
  static isTypeSupported = (type: string) => FakeRecorder.types.includes(type);
  state = "inactive";
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    queueMicrotask(() => {
      this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob(["ogg"]) }));
      this.dispatchEvent(new Event("stop"));
    });
  }
}

class FakeBlob {
  async arrayBuffer() { return new TextEncoder().encode("ogg").buffer; }
}

let seen: Recording[] = [];
const last = () => seen.at(-1)!;
let recorder: ReturnType<typeof createRecorder>;

beforeEach(() => {
  stopped = asked = 0;
  seen = [];
  answer = async () => stream;
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => (asked++, answer()) } });
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
  // jsdom's Blob has no arrayBuffer.
  vi.stubGlobal("Blob", FakeBlob);
  recorder = createRecorder((r) => seen.push(r));
});
afterEach(() => {
  recorder.close();
  vi.unstubAllGlobals();
});

describe("recording", () => {
  it("asks for the microphone only on start, and lets it go on stop", async () => {
    expect(asked).toBe(0);
    await recorder.start();
    expect(last()).toEqual({ step: "recording", seconds: 0 });
    recorder.stop();
    expect(stopped).toBe(1);
    await vi.waitFor(() => expect(last()).toMatchObject({ step: "done", ext: "ogg" }));
  });

  it.each([["cancel", () => recorder.cancel()], ["close", () => recorder.close()], ["the page hides", () => window.dispatchEvent(new Event("pagehide"))]])(
    "lets the microphone go on %s",
    async (_name, act) => {
      await recorder.start();
      act();
      expect(stopped).toBe(1);
    },
  );

  it("lets go of a microphone that the browser gives after a cancel", async () => {
    let give!: (s: unknown) => void;
    answer = () => new Promise((resolve) => (give = resolve));
    const started = recorder.start();
    recorder.cancel();
    give(stream);
    await started;
    expect(stopped).toBe(1);
    expect(last()).toEqual({ step: "idle" });
  });

  it.each([["NotAllowedError", "refused"], ["NotFoundError", "no-mic"]])("says so for %s", async (name, step) => {
    answer = async () => { throw new DOMException("no", name); };
    await recorder.start();
    expect(last()).toEqual({ step });
  });

  it("cannot record on a page that is not secure", () => {
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: false });
    expect(canRecord()).toBe("insecure");
  });
});

it("writes a WAV file that says its size and rate", () => {
  const wav = wavFile(new Float32Array([0, 1, -1]), 22050);
  const view = new DataView(wav.buffer);
  expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe("RIFF");
  expect([view.getUint32(4, true), view.getUint32(24, true), view.getUint32(40, true), view.getInt16(46, true)]).toEqual([wav.length - 8, 22050, 6, 32767]);
});
