import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { rescueEngine, startEngine } from "../src/engine";

/**
 * A database that cannot be opened, and its way back through a backup. Here the app's database is a real file, so the
 * stand-ins for expo-sqlite and expo-file-system work on the same folder.
 */
const mockDir = mkdtempSync(`${tmpdir()}/banki-`);
const database = `${mockDir}/banki.db`;

jest.mock("expo-sqlite", () => {
  const { nodeExpoDb, nodeExpoFile } = jest.requireActual("../test/node-expo-db");
  return {
    get defaultDatabaseDirectory() {
      return mockDir;
    },
    openDatabaseAsync: async (name: string) => (name === ":memory:" ? nodeExpoDb() : nodeExpoFile(`${mockDir}/${name}`)),
    deserializeDatabaseAsync: async (bytes: Uint8Array) => nodeExpoDb(bytes),
  };
});
jest.mock("expo-file-system", () => {
  const fs = jest.requireActual("node:fs");
  class File {
    path: string;
    constructor(dir: string, name: string) {
      this.path = `${dir.replace("file://", "")}/${name}`;
    }
    get exists() {
      return fs.existsSync(this.path);
    }
    delete() {
      fs.rmSync(this.path);
    }
    moveSync(to: { path: string }) {
      fs.renameSync(this.path, to.path);
    }
  }
  return { File };
});
jest.mock("expo-crypto", () => {
  const { createHash, randomFillSync, randomUUID } = jest.requireActual("node:crypto");
  return {
    CryptoDigestAlgorithm: { SHA1: "SHA-1" },
    randomUUID: () => randomUUID(),
    getRandomValues: (a: Uint8Array) => randomFillSync(a),
    digest: async (_: string, bytes: Uint8Array) => new Uint8Array(createHash("sha1").update(bytes).digest()).buffer,
  };
});

const fixture = new Uint8Array(readFileSync(`${__dirname}/../../app/tests/fixtures/apkg/basic-new.apkg`));
const BROKEN = "this is not a database, and it is long enough to have no SQLite header at all".repeat(40);

it("restores a good backup over a database that cannot be opened, and keeps the file for a bad one", async () => {
  const engine = await startEngine();
  await engine.importApkg(fixture);
  const decks = await engine.listDecks();
  const backup = await engine.backup();

  // The write-ahead log goes too, or SQLite would read the pages from it.
  for (const end of ["-wal", "-shm"]) rmSync(database + end, { force: true });
  writeFileSync(database, BROKEN);
  await expect(startEngine()).rejects.toThrow();

  await expect(rescueEngine(fixture)).rejects.toMatchObject({ name: "NotABackup" });
  await expect(rescueEngine(backup.slice(0, 4096))).rejects.toMatchObject({ name: "BrokenBackup" });
  expect(readFileSync(database, "utf8")).toBe(BROKEN);

  const rescued = await rescueEngine(backup);
  expect(await rescued.listDecks()).toEqual(decks);
  expect(existsSync(`${database}.broken`)).toBe(false);
});
