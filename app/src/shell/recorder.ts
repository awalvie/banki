/**
 * Records one sound with the microphone (ADR 0014). The microphone is asked for only by `start`, and is let go at
 * once on stop, on cancel, on `close` and when the page hides. Nothing leaves the device.
 */

/** Seconds. A recording stops by itself here: a WAV of this length stays under the size limit of a sound. */
export const MAX_SECONDS = 180;
const WAV_RATE = 22050;

export type Recording =
  | { step: "idle" | "asking" | "refused" | "no-mic" | "failed" }
  | { step: "recording"; seconds: number }
  | { step: "done"; bytes: Uint8Array; ext: "m4a" | "ogg" | "wav" };

/** "insecure": a browser gives the microphone only to https and localhost. "no": the browser cannot record. */
export function canRecord(): "yes" | "insecure" | "no" {
  if (!window.isSecureContext) return "insecure";
  return navigator.mediaDevices && typeof MediaRecorder !== "undefined" ? "yes" : "no";
}

/** What browsers record that Anki plays by its ending. WebM is not here: Anki takes a .webm file for a video. */
const FORMATS = [
  ["audio/mp4;codecs=mp4a.40.2", "m4a"],
  ["audio/ogg;codecs=opus", "ogg"],
  ["audio/mp4;codecs=opus", "m4a"],
  ["audio/mp4", "m4a"],
] as const;

/** A 16-bit mono WAV file. */
export function wavFile(samples: Float32Array, rate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return bytes;
}

/** For a browser that records none of `FORMATS`: decode what it recorded and write it as WAV. */
async function toWav(data: ArrayBuffer): Promise<Uint8Array> {
  const audio = await new OfflineAudioContext(1, 1, WAV_RATE).decodeAudioData(data);
  return wavFile(audio.getChannelData(0), audio.sampleRate);
}

export function createRecorder(onChange: (recording: Recording) => void) {
  let turn = 0;
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let clock: ReturnType<typeof setInterval> | undefined;
  let step: Recording["step"] = "idle";

  const set = (next: Recording) => {
    step = next.step;
    onChange(next);
  };
  const release = () => {
    clearInterval(clock);
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
  };
  /** Stops the microphone and forgets what was recorded. */
  const cancel = () => {
    turn++;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    recorder = null;
    release();
    set({ step: "idle" });
  };
  /** Ends the recording: it can then be heard. */
  const stop = () => {
    if (step === "asking") return cancel();
    if (step !== "recording") return;
    clearInterval(clock);
    recorder?.stop();
    release();
  };
  const hidden = () => document.visibilityState === "hidden" && stop();
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", stop);

  return {
    stop,
    cancel,
    /** Call it once, when the screen goes. */
    close() {
      cancel();
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", stop);
    },
    async start() {
      cancel();
      const mine = turn;
      set({ step: "asking" });
      try {
        const got = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (mine !== turn) return got.getTracks().forEach((track) => track.stop());
        stream = got;
        const format = FORMATS.find(([type]) => MediaRecorder.isTypeSupported(type));
        const made = new MediaRecorder(got, format && { mimeType: format[0] });
        const chunks: Blob[] = [];
        made.addEventListener("dataavailable", (e) => void chunks.push(e.data));
        made.addEventListener("stop", () => {
          if (mine !== turn) return;
          release();
          void (async () => {
            const data = await new Blob(chunks).arrayBuffer();
            const bytes = format ? new Uint8Array(data) : await toWav(data);
            if (mine === turn) set(bytes.length > 0 ? { step: "done", bytes, ext: format?.[1] ?? "wav" } : { step: "failed" });
          })().catch((e) => {
            console.error(e);
            if (mine === turn) set({ step: "failed" });
          });
        });
        recorder = made;
        made.start();
        const from = Date.now();
        set({ step: "recording", seconds: 0 });
        clock = setInterval(() => {
          const seconds = Math.floor((Date.now() - from) / 1000);
          if (seconds >= MAX_SECONDS) stop();
          else set({ step: "recording", seconds });
        }, 250);
      } catch (e) {
        if (mine !== turn) return;
        release();
        const name = e instanceof DOMException ? e.name : "";
        if (name === "NotAllowedError" || name === "SecurityError") set({ step: "refused" });
        else if (name === "NotFoundError" || name === "OverconstrainedError") set({ step: "no-mic" });
        else {
          console.error(e);
          set({ step: "failed" });
        }
      }
    },
  };
}
