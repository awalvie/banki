import { saveFile } from "../src/files";

/** `saveFile` says true only when the file left the app, and no copy of it stays in the cache. */
const mockCache = new Set<string>();
const mockSave = jest.fn<Promise<boolean>, [string, string]>();
jest.mock("../modules/save-file", () => ({ saveAsync: (from: string, name: string) => mockSave(from, name) }));
jest.mock("expo-document-picker", () => ({}));
jest.mock("expo-file-system", () => {
  class Entry {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === "string" ? p : p.uri)).join("/");
    }
    get exists() {
      return mockCache.has(this.uri);
    }
    create() {
      mockCache.add(this.uri);
    }
    async write() {}
    delete() {
      mockCache.delete(this.uri);
    }
  }
  return { File: Entry, Directory: Entry, Paths: { cache: "cache" } };
});
jest.mock("react-native", () => ({ Platform: { OS: "android" }, Share: {} }));

const bytes = new Uint8Array([1, 2, 3]);

it.each([true, false])("gives back what the save dialog says: %s", async (saved) => {
  mockSave.mockResolvedValueOnce(saved);
  await expect(saveFile("a.banki", bytes)).resolves.toBe(saved);
  expect(mockSave).toHaveBeenLastCalledWith(expect.stringMatching(/a\.banki$/), "a.banki");
  expect(mockCache.size).toBe(0);
});

it("throws when the file was not written, with its own error for a full disk", async () => {
  mockSave.mockRejectedValueOnce(new Error("The file was not saved: nope"));
  await expect(saveFile("a.banki", bytes)).rejects.toThrow("nope");
  mockSave.mockRejectedValueOnce(new Error("write failed: ENOSPC (No space left on device)"));
  await expect(saveFile("a.banki", bytes)).rejects.toMatchObject({ name: "OutOfRoom" });
  expect(mockCache.size).toBe(0);
});
