import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ServerError, SignedOut, type SyncApi } from "../engine/sync/api";
import { OtherLogin } from "../engine/sync/state";
import { Device, Server } from "../test/sync";
import { deleteLogin, endSession, findServer, keptLogin, NoBackup, sendAll, signIn, signOut, watchApi } from "./sync-steps";

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

const WHO = { name: "kari", password: "solskinn" };

async function withDeck() {
  const device = await Device.make();
  const deck = await device.engine.createDeck("Norsk ord");
  await device.engine.addCard(deck.id, { front: "huske", back: "to remember" });
  return device;
}

/** The server's api, with each logout counted. */
function counted(api: SyncApi) {
  const logout = vi.fn(api.logout);
  return { api: { ...api, logout }, logout };
}

describe("sign in", () => {
  test("a device with decks saves a backup first, then sync is on", async () => {
    const device = await withDeck();
    const server = new Server();
    const save = vi.fn(async () => expect(await device.engine.syncLogin()).toBeNull());
    await signIn({ engine: device.engine, api: server.api(), save }, "login", WHO);
    expect(save).toHaveBeenCalledOnce();
    expect(await device.engine.syncLogin()).toBe("u1");
    expect(keptLogin()?.id).toBe("u1");
  });

  test("an empty device saves none, and the same login again saves none", async () => {
    const device = await Device.make();
    const server = new Server();
    const save = vi.fn(async () => {});
    await signIn({ engine: device.engine, api: server.api(), save }, "signup", WHO);
    await device.engine.createDeck("Ny");
    await signIn({ engine: device.engine, api: server.api(), save }, "login", WHO);
    expect(save).not.toHaveBeenCalled();
  });

  test("no backup, no sync, and the session ends again", async () => {
    const device = await withDeck();
    const { api, logout } = counted(new Server().api());
    const save = async () => {
      throw new Error("disk full");
    };
    await expect(signIn({ engine: device.engine, api, save }, "login", WHO)).rejects.toBeInstanceOf(NoBackup);
    expect(await device.engine.syncLogin()).toBeNull();
    expect(logout).toHaveBeenCalledOnce();
  });

  test("another login never gets the decks", async () => {
    const device = await withDeck();
    await device.signIn(new Server(), "u1");
    const { api, logout } = counted(new Server().api({ user: "u2" }));
    await expect(signIn({ engine: device.engine, api, save: async () => {} }, "login", WHO)).rejects.toBeInstanceOf(OtherLogin);
    expect(await device.engine.syncLogin()).toBe("u1");
    expect(logout).toHaveBeenCalledOnce();
  });
});

describe("sign out", () => {
  test("sends what waits, then removes the decks", async () => {
    const device = await withDeck();
    const server = new Server();
    await device.signIn(server);
    const api = server.api();
    expect(await sendAll({ engine: device.engine, api })).toEqual({ lost: 0, ended: false });
    expect(server.rows.size).toBeGreaterThan(0);
    await signOut({ engine: device.engine, api });
    expect(await device.engine.listDecks()).toEqual([]);
    expect(await device.engine.syncLogin()).toBeNull();
    expect(keptLogin()).toBeNull();
  });

  test("with no server, says what would be lost, and ends the session when the server is back", async () => {
    const device = await withDeck();
    await device.signIn(new Server());
    let online = false;
    const { api, logout } = counted(new Server().api({ fail: () => (online ? null : "before") }));
    const { lost, ended } = await sendAll({ engine: device.engine, api });
    expect(lost).toBeGreaterThan(0);
    expect(ended).toBe(false);
    await signOut({ engine: device.engine, api });
    expect(await device.engine.listDecks()).toEqual([]);
    expect(await device.engine.syncLogin()).toBeNull();
    online = true;
    await endSession(api);
    await endSession(api);
    expect(logout).toHaveBeenCalledTimes(2);
  });

  test("with the session over, says so", async () => {
    const device = await withDeck();
    const server = new Server();
    await device.signIn(server);
    const api = { ...server.api(), hello: async () => ({ ...(await server.api().hello()), user: null }) };
    expect((await sendAll({ engine: device.engine, api })).ended).toBe(true);
  });

  test("a logout that the server answers with 'signed out' is done", async () => {
    const device = await withDeck();
    const api = { ...new Server().api(), logout: vi.fn(async () => Promise.reject(new SignedOut())) };
    await signOut({ engine: device.engine, api });
    await endSession(api);
    expect(api.logout).toHaveBeenCalledOnce();
  });
});

test("delete login keeps the decks and stops sync", async () => {
  const device = await withDeck();
  const server = new Server();
  await device.signIn(server);
  await deleteLogin({ engine: device.engine, api: server.api() }, WHO.password);
  expect(await device.engine.syncLogin()).toBeNull();
  expect(await device.engine.listDecks()).toHaveLength(1);
});

test("rows that this device sent are no news, rows of another are", async () => {
  const server = new Server();
  const one = await withDeck();
  const two = await Device.make();
  await one.signIn(server);
  await two.signIn(server);
  const watched = watchApi(server.api());
  await one.engine.sync({ api: watched.api });
  watched.seen();
  await one.engine.sync({ api: watched.api });
  expect(watched.came()).toBe(false);
  await two.sync(server);
  await two.engine.createDeck("Fra telefonen");
  await two.sync(server);
  await one.engine.sync({ api: watched.api });
  expect(watched.came()).toBe(true);
});

test("no banki server: a page or a 404 means no sync, a failed request says nothing", async () => {
  const api = (answer: () => Promise<never>) => ({ ...new Server().api(), hello: answer });
  expect(await findServer(api(() => Promise.reject(new SyntaxError("<"))))).toBe(false);
  expect(await findServer(api(() => Promise.reject(new ServerError(404, null))))).toBe(false);
  expect(await findServer(new Server().api({ fail: () => "before" }))).toBeNull();
  expect(await findServer(api(() => Promise.reject(new ServerError(502, null))))).toBeNull();
  expect(await findServer(new Server().api())).toMatchObject({ signup: true });
});
