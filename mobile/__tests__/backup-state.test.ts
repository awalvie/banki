const mockFiles = new Map<string, string>();
jest.mock("expo-file-system", () => ({
  Paths: { document: "doc" },
  File: class {
    name: string;
    constructor(_: string, name: string) {
      this.name = name;
    }
    textSync() {
      const text = mockFiles.get(this.name);
      if (text === undefined) throw new Error("no file");
      return text;
    }
    writeSync(text: string) {
      mockFiles.set(this.name, text);
    }
  },
}));

const load = () => {
  let state: typeof import("../src/backup-state");
  jest.isolateModules(() => void (state = require("../src/backup-state")));
  return state!;
};
const saved = () => JSON.parse(mockFiles.get("backup-state.json") ?? "null");

it("moves from no backup to saved to changed, and keeps it over a restart", () => {
  const first = load();
  first.noteChange();
  expect(saved()).toBeNull();
  first.noteBackup(1000);
  expect(saved()).toEqual({ state: "saved", at: 1000 });

  const second = load();
  second.noteChange();
  expect(saved()).toEqual({ state: "changed", at: 1000 });
  // A restore does not change when the last backup was made.
  second.noteRestored();
  expect(saved()).toEqual({ state: "saved", at: 1000 });
});
