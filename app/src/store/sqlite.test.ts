import { describe, expect, it } from "vitest";
import { memoryStore } from "../test/memory-store";

describe("batch", () => {
  it("writes every statement when all of them work", async () => {
    const store = await memoryStore();
    await store.run("CREATE TABLE t (x INTEGER)");
    await store.batch([
      { sql: "INSERT INTO t VALUES (?)", params: [1] },
      { sql: "INSERT INTO t VALUES (?)", params: [2] },
    ]);
    expect(await store.all("SELECT x FROM t ORDER BY x")).toEqual([{ x: 1 }, { x: 2 }]);
  });

  it("writes nothing when one statement fails", async () => {
    const store = await memoryStore();
    await store.run("CREATE TABLE t (x INTEGER NOT NULL)");
    await expect(
      store.batch([
        { sql: "INSERT INTO t VALUES (?)", params: [1] },
        { sql: "INSERT INTO t VALUES (?)", params: [null] },
      ]),
    ).rejects.toThrow();
    expect(await store.all("SELECT x FROM t")).toEqual([]);
  });

  it("says OutOfRoom when the database is full, keeps nothing, and the store still works", async () => {
    const store = await memoryStore();
    await store.run("CREATE TABLE t (x TEXT)");
    const [{ pages }] = await store.all<{ pages: number }>("SELECT page_count AS pages FROM pragma_page_count");
    await store.run(`PRAGMA max_page_count = ${pages + 2}`);
    const big = "x".repeat(100_000);
    await expect(store.batch([{ sql: "INSERT INTO t VALUES (?)", params: [big] }])).rejects.toMatchObject({ name: "OutOfRoom" });
    expect(await store.all("SELECT x FROM t")).toEqual([]);
    await store.run("INSERT INTO t VALUES ('small')");
    expect(await store.all("SELECT x FROM t")).toEqual([{ x: "small" }]);
  });

  it("lets no other call run inside the transaction", async () => {
    const store = await memoryStore();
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
});
