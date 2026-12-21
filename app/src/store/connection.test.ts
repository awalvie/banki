import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createEngine } from "../engine";
import { makeImporter } from "../engine/import/import-apkg";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { connect, type WorkerLike } from "./connection";
import { createHandler } from "./handler";
import type { Reply, Request } from "./protocol";

const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url)));
const clock = { now: () => Date.UTC(2026, 11, 1, 10) };
/** Each message takes its own turn, like a message to a real worker. */
const later = (run: () => void) => void setTimeout(run, 0);

/** A worker made of the real handler and an in-memory store, with the messages copied as a worker would. */
async function setup() {
  const store = await memoryStore();
  const importer = makeImporter({ store, clock, openFile });
  const seen: Request[] = [];
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage(message, transfer = []) {
      const copy = structuredClone(message, { transfer });
      seen.push(copy);
      later(() => void handle(copy));
    },
    terminate() {},
  };
  const handle = createHandler(Promise.resolve({ store, mode: "memory", importer, backup: testBackup(store), exporter: testExporter(store) }), (reply: Reply, transfer?: Transferable[]) =>
    later(() => worker.onmessage?.({ data: structuredClone(reply, { transfer }) } as MessageEvent<Reply>)),
  );
  const connection = await connect(worker);
  const engine = await createEngine({ store: connection.store, clock, importer: connection.importer, backup: connection.backup, exporter: connection.exporter });
  return { engine, seen };
}

describe("store connection", () => {
  it("fails every call, and says so, once another tab has the decks", async () => {
    const worker: WorkerLike = {
      onmessage: null,
      onerror: null,
      onmessageerror: null,
      // Answers the start, then nothing: the calls after it are still waiting when the tab loses the decks.
      postMessage: (m) => {
        if (m.op === "open" || m.op === "stray") later(() => worker.onmessage?.({ data: { id: m.id, ok: true, value: m.op === "open" ? "idb" : false } } as MessageEvent<Reply>));
      },
      terminate() {},
    };
    const { store, onLost } = await connect(worker);
    let told = 0;
    onLost(() => told++);
    const pending = store.run("UPDATE deck SET name = 'x'");
    worker.onmessage?.({ data: { lost: true } } as MessageEvent<Reply>);
    await expect(pending).rejects.toMatchObject({ name: "StoreLocked" });
    await expect(store.all("SELECT 1")).rejects.toMatchObject({ name: "StoreLocked" });
    onLost(() => told++);
    expect(told).toBe(2);
  });

  it("reads and writes through the worker", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Norsk ord");
    expect((await engine.listDecks()).map((d) => d.id)).toEqual([deck.id]);
  });

  it("brings progress back, then the result, and the worker writes only after the page says go", async () => {
    const { engine, seen } = await setup();
    const steps: string[] = [];
    const result = await engine.importApkg(bytesOf("basic-legacy.apkg"), { onProgress: (p) => void steps.push(p.step) });
    expect(steps[0]).toBe("cards");
    expect(steps.at(-1)).toBe("writing");
    expect(result.decks[0]).toMatchObject({ name: "Norsk ord", cards: 5 });
    expect((await engine.listDecks())[0].cards).toBe(5);
    const ops = seen.map((m) => m.op);
    expect(ops).toContain("go");
    expect(ops).not.toContain("cancel");
  });

  it("a cancel before the write stops the import and leaves nothing", async () => {
    const { engine, seen } = await setup();
    const controller = new AbortController();
    await expect(
      engine.importApkg(bytesOf("basic-legacy.apkg"), { signal: controller.signal, onProgress: () => controller.abort() }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(await engine.listDecks()).toEqual([]);
    expect(seen.map((m) => m.op)).toContain("cancel");
    expect(seen.map((m) => m.op)).not.toContain("go");
  });

  it("a cancel that comes before the call does not send the file", async () => {
    const { engine, seen } = await setup();
    const controller = new AbortController();
    controller.abort();
    await expect(engine.importApkg(bytesOf("basic-legacy.apkg"), { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(seen.map((m) => m.op)).not.toContain("import");
  });

  it("gives the name of an error from the worker", async () => {
    const { engine } = await setup();
    await expect(engine.importApkg(bytesOf("not-a-deck.txt"))).rejects.toMatchObject({ name: "NotAnAnkiDeck" });
  });

  it("backs up and restores through the worker, and gives the name of a bad file", async () => {
    const { engine } = await setup();
    await engine.createDeck("Norsk ord");
    const file = await engine.backup();
    await engine.createDeck("Extra");
    await engine.restore(file);
    expect((await engine.listDecks()).map((d) => d.name)).toEqual(["Norsk ord"]);
    await expect(engine.restore(bytesOf("not-a-deck.txt"))).rejects.toMatchObject({ name: "NotABackup" });
  });
});
