import { afterEach, describe, expect, it, vi } from "vitest";
import { languageName, speak, voiceFor } from "./speech";

const voice = (voiceURI: string, lang: string, localService: boolean, isDefault = false) => ({ voiceURI, lang, localService, default: isDefault });

/** A browser with these voices. `said` is what it was asked to say. */
function browser(voices: ReturnType<typeof voice>[]) {
  const said: { text: string; voice: unknown; lang: string }[] = [];
  vi.stubGlobal("speechSynthesis", { getVoices: () => voices, cancel: vi.fn(), speak: (u: (typeof said)[number]) => said.push(u) });
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
  return said;
}

afterEach(() => vi.unstubAllGlobals());

const REMOTE = voice("Google norsk", "nb-NO", false, true);
const LOCAL = voice("espeak nb", "nb_NO", true);

describe("speak", () => {
  it("uses the local voice, not a remote default one", () => {
    const said = browser([REMOTE, LOCAL]);
    expect(speak("huske", "nb-NO")).toBe(true);
    expect(said).toMatchObject([{ text: "huske", voice: LOCAL }]);
  });

  it("says nothing when the only voice of the language is remote", () => {
    const said = browser([REMOTE, voice("en", "en-US", true, true)]);
    expect(speak("huske", "nb-NO")).toBe(false);
    expect(said).toEqual([]);
  });

  it("never takes a voice that does not say it is local", () => {
    expect(voiceFor([{ ...LOCAL, localService: undefined as unknown as boolean }], "nb-NO")).toBeNull();
  });

  it("takes another country of the same language", () => {
    expect(voiceFor([voice("us", "en-US", true)], "en-GB")?.voiceURI).toBe("us");
  });
});

describe("languageName", () => {
  it("names a language, also with Android's underscore", () => {
    expect(languageName("nb_NO")).toContain("Norwegian");
  });
});
