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
  expect(saved()).toEqual({ state: "saved", at: 1000, since: 1000 });

  const second = load();
  second.noteChange();
  expect(saved()).toEqual({ state: "changed", at: 1000, since: 1000 });
  // A restore does not change when the last backup was made.
  second.noteRestored();
  expect(saved()).toEqual({ state: "saved", at: 1000, since: expect.any(Number) });
  expect(saved().since).toBeGreaterThan(1000);
});

it("comes back after 200 ratings since the last backup or restore", async () => {
  mockFiles.clear();
  const app = load();
  const times: number[] = [];
  app.noteBackup(1000);
  await app.noteRatings(async (t) => (times.push(t), 199));
  expect(saved().state).toBe("saved");
  await app.noteRatings(async (t) => (times.push(t), 200));
  expect(saved().state).toBe("changed");
  expect(times).toEqual([1000, 1000]);
});

it("counts from the last backup for a file that has no start", async () => {
  mockFiles.clear();
  mockFiles.set("backup-state.json", JSON.stringify({ state: "saved", at: 500 }));
  const app = load();
  const times: number[] = [];
  await app.noteRatings(async (t) => (times.push(t), 0));
  expect(times).toEqual([500]);
});
