/** Restore with sync on, the files of the cards, the step to the new schema, and the `fetch` calls. */
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { openFile, testBackup } from "../../test/memory-store";
import { broken, Device, rowsOf, Server, serverRows } from "../../test/sync";
import { sha256Hex, sha256Sync } from "../crypto";
import { flatDecks, type Engine } from "../engine";
import { migrate, MIGRATIONS } from "../schema";
import { fetchApi, Offline, ServerError, SignedOut, WrongFormat } from "./api";
import { MAX_MEDIA_BYTES } from "./wire";

const paths = async (engine: Engine) => flatDecks(await engine.listDecks()).map((d) => d.path).sort();
const cards = async (engine: Engine) => (await Promise.all(flatDecks(await engine.listDecks()).map((d) => engine.listCards(d.id)))).flat();
const picture = (name: string, byte = 1) => ({ name, bytes: Uint8Array.from([137, 80, 78, 71, byte]) });
const file = async (d: Device, name: string) => (await d.store.all<{ bytes: Uint8Array }>("SELECT bytes FROM media WHERE name = ?", [name]))[0]?.bytes;

async function settle(server: Server, ...devices: Device[]) {
  for (let i = 0; i < 3; i++) for (const d of devices) await d.sync(server);
  for (const d of devices) {
    expect(await rowsOf(d.store)).toEqual(serverRows(server));
    expect(await broken(d.store)).toEqual([]);
    expect(await d.engine.unsent()).toBe(0);
  }
}

async function pair() {
  const server = new Server();
  const [a, b] = [await Device.make(), await Device.make()];
  const deck = await a.engine.createDeck("Norsk");
  await a.engine.addCard(deck.id, { front: "hund", back: "dog" });
  await a.signIn(server);
  await a.sync(server);
  await b.signIn(server);
  await b.sync(server);
  return { server, a, b, deck };
}

describe("restore with sync on", () => {
  it("brings the other devices to the backup, with each deck once", async () => {
    const { server, a, b, deck } = await pair();
    const backup = await a.engine.backup();
    await a.tick(a.clock.time + 60_000);
    await a.engine.addCard(deck.id, { front: "katt", back: "cat" });
    await a.sync(server);
    await b.sync(server);
    await a.tick(a.clock.time + 60_000);
    await a.engine.restore(backup);
    await settle(server, a, b);
    expect(await paths(b.engine)).toEqual(["Norsk"]);
    expect((await cards(b.engine)).map((c) => c.front)).toContain("hund");
    expect((await cards(b.engine)).map((c) => c.front)).not.toContain("katt");
  });

  it("restores a backup from before decks had a uid, without a second copy of a deck", async () => {
    const { server, a, b } = await pair();
    const old = await openFile();
    // The schema as it was: every step but the last.
    for (let v = 0; v < MIGRATIONS.length - 1; v++) {
      const step = MIGRATIONS[v]!;
      if (typeof step === "string") await old.run(step);
      else await step(old);
    }
    await old.run(`PRAGMA user_version = ${MIGRATIONS.length - 1}`);
    await old.run("PRAGMA application_id = 1650552427");
    await old.run("INSERT INTO deck (id, name, created_at, emoji, cover, new_per_day) VALUES (7, 'Norsk', 1, '📚', 'sun', 10)");
    await a.tick(a.clock.time + 60_000);
    await a.engine.restore(await old.file());
    await settle(server, a, b);
    expect(await paths(a.engine)).toEqual(["Norsk"]);
    expect(await paths(b.engine)).toEqual(["Norsk"]);
  });

  it("puts no sync table in a backup", async () => {
    const { a } = await pair();
    const copy = await openFile(await testBackup(a.store).create());
    for (const table of ["sync_row", "sync_waiting", "sync_media"]) expect(await copy.all(`SELECT 1 FROM ${table}`)).toEqual([]);
    expect(await copy.all("SELECT enabled, server FROM sync_state")).toEqual([{ enabled: 0, server: null }]);
  });

  it("sends everything again when the server is behind this device", async () => {
    const { server, a } = await pair();
    server.rows.clear();
    server.seq = 0;
    await a.sync(server);
    expect(serverRows(server)).toEqual(await rowsOf(a.store));
  });
});

describe("files of the cards", () => {
  it("go to the server and to the other devices", async () => {
    const { server, a, b, deck } = await pair();
    await a.engine.addCard(deck.id, { front: 'x <img src="a.png">', back: "y" }, { pictures: [picture("a.png")] });
    await settle(server, a, b);
    expect(await file(b, "a.png")).toEqual(picture("a.png").bytes);
  });

  it("say so with their own signal, not as a change of the cards", async () => {
    const { server, a, b, deck } = await pair();
    for (const n of [1, 2, 3]) await a.engine.addCard(deck.id, { front: `x${n} <img src="p${n}.png">`, back: "y" }, { pictures: [picture(`p${n}.png`, n)] });
    await a.sync(server);
    await b.sync(server);
    await b.store.run("DELETE FROM media");
    await b.store.run("UPDATE sync_state SET media = 1");
    let [files, content] = [0, 0];
    const stop = b.engine.onMediaChange(() => files++);
    b.engine.onContentChange(() => content++);
    await b.sync(server);
    expect([files, content]).toEqual([1, 0]);
    stop();
    await b.store.run("DELETE FROM media");
    await b.store.run("UPDATE sync_state SET media = 1");
    await b.sync(server);
    expect(files).toBe(1);
  });

  it("come in during a review too", async () => {
    const { server, a, b, deck } = await pair();
    await a.engine.addCard(deck.id, { front: 'x <img src="p1.png">', back: "y" }, { pictures: [picture("p1.png", 1)] });
    await a.sync(server);
    // The review starts after the rows came in, and before the files did.
    const api = server.api();
    await expect(b.engine.sync({ api: { ...api, getMedia: () => Promise.reject(new Offline()) } })).rejects.toThrow(Offline);
    expect(await b.store.all("SELECT 1 FROM media")).toEqual([]);
    await b.sync(server, { sendOnly: true });
    expect(await b.store.all("SELECT name FROM media")).toEqual([{ name: "p1.png" }]);
  });

  it("go on where they stopped", async () => {
    const { server, a, b, deck } = await pair();
    for (const n of [1, 2, 3]) await a.engine.addCard(deck.id, { front: `x${n} <img src="p${n}.png">`, back: "y" }, { pictures: [picture(`p${n}.png`, n)] });
    await a.sync(server);
    const api = server.api();
    let got = 0;
    await expect(
      b.engine.sync({ api: { ...api, getMedia: async (hash) => (++got > 2 ? Promise.reject(new Offline()) : api.getMedia(hash)) } }),
    ).rejects.toThrow(Offline);
    expect((await b.store.all("SELECT 1 FROM media")).length).toBe(2);
    got = 0;
    await b.engine.sync({ api: { ...api, getMedia: (hash) => (got++, api.getMedia(hash)) } });
    expect(got).toBe(1);
    expect((await b.store.all("SELECT 1 FROM media")).length).toBe(3);
  });

  it("give the second of two files with one name a new name, in its notes", async () => {
    const { server, a, b, deck } = await pair();
    const [there] = await b.engine.listDecks();
    await a.engine.addCard(deck.id, { front: 'from a <img src="a.png">', back: "y" }, { pictures: [picture("a.png", 1)] });
    await b.engine.addCard(there!.id, { front: 'from b <img src="a.png">', back: "y" }, { pictures: [picture("a.png", 2)] });
    await a.sync(server);
    await settle(server, b, a);
    for (const d of [a, b]) {
      const fields = (await d.store.all<{ fields: string }>("SELECT fields FROM note")).map((r) => (JSON.parse(r.fields) as string[])[0]!);
      const second = fields.find((f) => f.startsWith("from b"))!.match(/src="([^"]+)"/)![1]!;
      expect(second).not.toBe("a.png");
      expect(await file(d, "a.png")).toEqual(picture("a.png", 1).bytes);
      expect(await file(d, second)).toEqual(picture("a.png", 2).bytes);
    }
  });

  it("keep a file that is too big on its device, and do not count it as unsent", async () => {
    const { server, a, deck } = await pair();
    const bytes = new Uint8Array(MAX_MEDIA_BYTES + 1);
    await a.engine.addCard(deck.id, { front: 'x <img src="big.png">', back: "y" }, { pictures: [{ name: "big.png", bytes }] });
    await a.sync(server);
    expect(server.names.has("big.png")).toBe(false);
    expect(await a.engine.unsent()).toBe(0);
  });

  it("have the same hash in plain code as in the browser", async () => {
    for (const size of [0, 1, 55, 56, 63, 64, 65, 1000]) {
      const bytes = Uint8Array.from({ length: size }, (_, i) => i * 7);
      const want = createHash("sha256").update(bytes).digest("hex");
      expect(Buffer.from(sha256Sync(bytes)).toString("hex")).toBe(want);
      expect(await sha256Hex(bytes)).toBe(want);
    }
  });
});

describe("the step to the new schema", () => {
  it("gives each old deck its own uid, and new decks one too", async () => {
    const store = await openFile();
    for (let v = 0; v < MIGRATIONS.length - 1; v++) {
      const step = MIGRATIONS[v]!;
      if (typeof step === "string") await store.run(step);
      else await step(store);
    }
    await store.run(`PRAGMA user_version = ${MIGRATIONS.length - 1}`);
    await store.run("INSERT INTO deck (name, created_at, emoji, cover, new_per_day) VALUES ('a', 1, 'x', 'sun', 10), ('b', 1, 'x', 'sun', 10)");
    await migrate(store);
    await store.run("INSERT INTO deck (name, created_at, emoji, cover, new_per_day) VALUES ('c', 1, 'x', 'sun', 10)");
    const uids = (await store.all<{ uid: string }>("SELECT uid FROM deck")).map((r) => r.uid);
    expect(uids.every((u) => /^[0-9a-f]{32}$/.test(u))).toBe(true);
    expect(new Set(uids).size).toBe(3);
  });
});

describe("the fetch calls", () => {
  const made: { url: string; init: RequestInit }[] = [];
  const api = (answer: () => Response) =>
    fetchApi({ fetch: (async (url: string, init: RequestInit) => (made.push({ url, init }), answer())) as typeof fetch });
  const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });

  it("use relative paths, mark writes and pack bodies", async () => {
    made.length = 0;
    await api(json({ rows: [], more: false })).rows(3, 10);
    await api(json({ seqs: [] })).push({ format: 1, rows: [] });
    expect(made.map((m) => m.url)).toEqual(["api/rows?after=3&limit=10", "api/rows"]);
    expect(made[0]!.init.headers).not.toHaveProperty("X-Banki");
    expect(made[1]!.init.headers).toMatchObject({ "X-Banki": "1", "Content-Encoding": "gzip" });
    expect(JSON.parse(gunzipSync(made[1]!.init.body as Uint8Array).toString())).toEqual({ format: 1, rows: [] });
  });

  it("give an error a screen can tell apart", async () => {
    await expect(api(json({ error: "signed-out" }, 401)).hello()).rejects.toThrow(SignedOut);
    await expect(api(json({ error: "format" }, 409)).hello()).rejects.toThrow(WrongFormat);
    await expect(api(() => new Response("no", { status: 500 })).hello()).rejects.toThrow(ServerError);
    await expect(api(() => { throw new TypeError("network"); }).hello()).rejects.toThrow(Offline);
    expect(await api(json({ error: "not-found" }, 404)).getMedia("x")).toBeNull();
  });
});
