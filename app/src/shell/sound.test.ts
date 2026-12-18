// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaFile } from "../engine";
import { playSound, SoundBlocked, SoundNotFound, SoundUnsupported, stopSound } from "./sound";

const file: MediaFile = { bytes: new Uint8Array([1, 2]), type: "audio/wav" };
const store = (names: string[] = ["a.wav", "b.wav"]) => async (asked: string[]) => new Map(asked.filter((n) => names.includes(n)).map((n) => [n, file]));

class FakeAudio {
  static all: FakeAudio[] = [];
  static failWith: string | null = null;
  paused = false;
  listeners = new Map<string, () => void>();
  constructor(public url: string) {
    FakeAudio.all.push(this);
  }
  addEventListener(type: string, fn: () => void) { this.listeners.set(type, fn); }
  pause() { this.paused = true; }
  async play() {
    if (FakeAudio.failWith) throw new DOMException("no", FakeAudio.failWith);
  }
}

let n = 0;
let revoked: string[] = [];
beforeEach(() => {
  FakeAudio.all = [];
  FakeAudio.failWith = null;
  revoked = [];
  vi.stubGlobal("Audio", FakeAudio);
  URL.createObjectURL = () => `blob:${++n}`;
  URL.revokeObjectURL = (url) => void revoked.push(url);
});
afterEach(() => {
  stopSound();
  vi.unstubAllGlobals();
});

describe("playSound", () => {
  it("plays the stored file", async () => {
    await playSound(store(), "a.wav");
    expect(FakeAudio.all).toHaveLength(1);
  });

  it("stops the sound before and frees its URL when a new one starts", async () => {
    await playSound(store(), "a.wav");
    const [first] = FakeAudio.all;
    await playSound(store(), "b.wav");
    expect(first.paused).toBe(true);
    expect(revoked).toEqual([first.url]);
  });

  it("stops and frees the sound on stopSound, and does it once", async () => {
    await playSound(store(), "a.wav");
    stopSound();
    stopSound();
    expect(FakeAudio.all[0].paused).toBe(true);
    expect(revoked).toEqual([FakeAudio.all[0].url]);
  });

  it("frees the file when the sound ends", async () => {
    await playSound(store(), "a.wav");
    FakeAudio.all[0].listeners.get("ended")!();
    expect(revoked).toEqual([FakeAudio.all[0].url]);
  });

  it("does not report an AbortError, which a quick second press causes", async () => {
    FakeAudio.failWith = "AbortError";
    await expect(playSound(store(), "a.wav")).resolves.toBeUndefined();
  });

  it("plays only the last of two quick presses", async () => {
    await Promise.all([playSound(store(), "a.wav"), playSound(store(), "b.wav")]);
    expect(FakeAudio.all).toHaveLength(1);
  });

  it("does not play a sound that was stopped while its file loaded", async () => {
    const pending = playSound(store(), "a.wav");
    stopSound();
    await pending;
    expect(FakeAudio.all).toHaveLength(0);
  });

  it("gives each failure its own error", async () => {
    await expect(playSound(store(), "missing.wav")).rejects.toBeInstanceOf(SoundNotFound);
    FakeAudio.failWith = "NotAllowedError";
    await expect(playSound(store(), "a.wav")).rejects.toBeInstanceOf(SoundBlocked);
    FakeAudio.failWith = "NotSupportedError";
    await expect(playSound(store(), "a.wav")).rejects.toBeInstanceOf(SoundUnsupported);
  });
});
