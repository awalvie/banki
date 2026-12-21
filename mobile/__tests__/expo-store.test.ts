import { expoStore, withoutWal } from "../src/expo-store";
import { nodeExpoDb } from "../test/node-expo-db";

// The same cases as app/src/store/sqlite.test.ts: the contract of `Store.batch`.
const fresh = () => expoStore(nodeExpoDb());

describe("batch", () => {
  it("writes every statement when all of them work", async () => {
    const store = await fresh();
    await store.run("CREATE TABLE t (x INTEGER)");
    await store.batch([
      { sql: "INSERT INTO t VALUES (?)", params: [1] },
      { sql: "INSERT INTO t VALUES (?)", params: [2] },
    ]);
    expect(await store.all("SELECT x FROM t ORDER BY x")).toEqual([{ x: 1 }, { x: 2 }]);
  });

  it("writes nothing when one statement fails", async () => {
    const store = await fresh();
    await store.run("CREATE TABLE t (x INTEGER NOT NULL)");
    await expect(
      store.batch([
        { sql: "INSERT INTO t VALUES (?)", params: [1] },
        { sql: "INSERT INTO t VALUES (?)", params: [null] },
      ]),
    ).rejects.toThrow();
    expect(await store.all("SELECT x FROM t")).toEqual([]);
  });

  it("lets no other call run inside the transaction", async () => {
    const store = await fresh();
    await store.run("CREATE TABLE t (x INTEGER NOT NULL)");
    const failing = store.batch([
      { sql: "INSERT INTO t VALUES (?)", params: [1] },
      { sql: "INSERT INTO t VALUES (?)", params: [null] },
    ]);
    const other = store.run("INSERT INTO t VALUES (?)", [7]);
    await expect(failing).rejects.toThrow();
    await other;
    expect(await store.all("SELECT x FROM t")).toEqual([{ x: 7 }]);
  });

  it("says OutOfRoom when the database is full, keeps nothing, and still works", async () => {
    const store = await fresh();
    await store.run("CREATE TABLE t (x TEXT)");
    const [{ pages }] = await store.all<{ pages: number }>("SELECT page_count AS pages FROM pragma_page_count");
    await store.run(`PRAGMA max_page_count = ${pages + 2}`);
    await expect(store.batch([{ sql: "INSERT INTO t VALUES (?)", params: ["x".repeat(100_000)] }])).rejects.toMatchObject({ name: "OutOfRoom" });
    expect(await store.all("SELECT x FROM t")).toEqual([]);
    await store.run("INSERT INTO t VALUES ('small')");
    expect(await store.all("SELECT x FROM t")).toEqual([{ x: "small" }]);
  });
});

describe("run and all", () => {
  it("runs a script of many statements, and binds bytes", async () => {
    const store = await fresh();
    await store.run("CREATE TABLE t (b BLOB); CREATE VIEW v AS SELECT * FROM t");
    await store.run("INSERT INTO t VALUES (?)", [new Uint8Array([1, 2, 3])]);
    const [row] = await store.all<{ b: Uint8Array }>("SELECT b FROM v");
    expect([...row!.b]).toEqual([1, 2, 3]);
  });

  it("turns foreign keys on", async () => {
    const store = await fresh();
    expect(await store.all("PRAGMA foreign_keys")).toEqual([{ foreign_keys: 1 }]);
  });
});

describe("withoutWal", () => {
  it("sets the journal bytes of a WAL file to 1 and leaves other files as they are", () => {
    const wal = new Uint8Array(100);
    wal[18] = 2;
    wal[19] = 2;
    const plain = withoutWal(wal);
    expect([plain[18], plain[19]]).toEqual([1, 1]);
    expect(wal[18]).toBe(2);
    const other = new Uint8Array(100).fill(1);
    expect(withoutWal(other)).toBe(other);
  });
});
