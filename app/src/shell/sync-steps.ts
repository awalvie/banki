/*
 * The steps of sign in, sign out and delete login (ADR 0018), apart from the screens. The login's name and a
 * sign out that the server did not hear of are kept in `localStorage`.
 */
import type { Engine, SyncApi } from "../engine/engine";
import { ServerError, SignedOut } from "../engine/sync/api";

const NAME_KEY = "banki.login";
const LEFT_KEY = "banki.logout";
/** A server that does not answer must not hold up a sign out. */
export const WAIT_MS = 8000;

const keep = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Not stored. banki asks the server again.
  }
};
const kept = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export type Login = { id: string; name: string };

export const keptLogin = (): Login | null => {
  try {
    return JSON.parse(kept(NAME_KEY) ?? "null") as Login | null;
  } catch {
    return null;
  }
};
export const keepLogin = (login: Login | null) => keep(NAME_KEY, login && JSON.stringify(login));

const within = <T>(work: Promise<T>): Promise<T> =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("The server does not answer.")), WAIT_MS))]);

/** The device had no sync, but its backup file could not be made, so sync stays off. */
export class NoBackup extends Error {
  override name = "NoBackup";
}

export type Who = { name: string; password: string };

/**
 * Signs in (or makes the login) and turns sync on. A device with decks of no login saves a backup file first.
 * If that fails, or the decks belong to another login, the new session ends again. The caller then syncs.
 */
export async function signIn({ engine, api, save }: { engine: Engine; api: SyncApi; save: () => Promise<void> }, how: "login" | "signup", who: Who): Promise<Login> {
  const hello = await api[how](who);
  // This session took the place of one that the server did not hear the end of.
  keep(LEFT_KEY, null);
  const user = hello.user;
  if (!user) throw new SignedOut();
  try {
    if ((await engine.syncLogin()) === null && (await engine.listDecks()).length > 0) {
      await save().catch((cause) => {
        throw new NoBackup("No backup.", { cause });
      });
    }
    await engine.syncOn(user.id, hello.server);
  } catch (e) {
    await api.logout().catch(() => keep(LEFT_KEY, "1"));
    throw e;
  }
  keepLogin(user);
  return user;
}

/**
 * The first half of a sign out: send what waits. `lost`: changes that only this device has. `ended`: the session
 * is over, so banki cannot know what the server has.
 */
export async function sendAll({ engine, api }: { engine: Engine; api: SyncApi }): Promise<{ lost: number; ended: boolean }> {
  let ended = false;
  try {
    // Asked first, with a time limit: with no server there is nothing to wait for.
    const hello = await within(api.hello(AbortSignal.timeout(WAIT_MS)));
    ended = !hello.user;
    await engine.sync({ api });
  } catch (e) {
    ended ||= e instanceof SignedOut;
  }
  return { lost: await engine.unsent(), ended };
}

/** Ends a session that the server did not hear the end of. Only with sync off. */
export async function endSession(api: SyncApi): Promise<void> {
  if (kept(LEFT_KEY) === null) return;
  try {
    await within(api.logout());
  } catch (e) {
    if (!(e instanceof SignedOut)) return;
  }
  keep(LEFT_KEY, null);
}

/**
 * The second half: end the session and remove the decks. With no server, the cookie stays: banki does not sign in
 * from a cookie (only the store says that sync is on), and it ends the session when the server is back.
 */
export async function signOut({ engine, api }: { engine: Engine; api: SyncApi }): Promise<void> {
  keep(LEFT_KEY, "1");
  await endSession(api);
  await engine.clear();
  keepLogin(null);
}

/** Deletes the login on the server. The decks stay here. */
export async function deleteLogin({ engine, api }: { engine: Engine; api: SyncApi }, password: string): Promise<void> {
  await api.leave(password);
  await engine.syncOff();
  keepLogin(null);
}

/** The api, and whether a sync got rows that this device did not send itself: those the screens must read again. */
export function watchApi(api: SyncApi) {
  const sent = new Set<number>();
  let came = false;
  const watched: SyncApi = {
    ...api,
    async rows(after, limit, signal) {
      const page = await api.rows(after, limit, signal);
      // What this device sent comes back once, and is no news.
      for (const row of page.rows) if (!sent.delete(row.seq)) came = true;
      return page;
    },
    async push(push, signal) {
      const pushed = await api.push(push, signal);
      for (const seq of pushed.seqs) if (seq !== null) sent.add(seq);
      return pushed;
    },
  };
  return {
    api: watched,
    came: () => came,
    seen: () => {
      came = false;
    },
  };
}

/** Is there a banki server here? `null`: cannot tell now, ask again later. */
export async function findServer(api: SyncApi): Promise<{ signup: boolean; user: Login | null } | false | null> {
  if (typeof location !== "undefined" && !/^https?:$/.test(location.protocol)) return false;
  try {
    const hello = await api.hello(AbortSignal.timeout(WAIT_MS));
    return hello?.banki === 1 ? { signup: hello.signup, user: hello.user } : false;
  } catch (e) {
    // A page, a 404 or another answer that is not banki's: no sync here. A failed request says nothing.
    // A 5xx is a server or a proxy that is down for now.
    return (e instanceof ServerError && e.status < 500) || e instanceof SyntaxError ? false : null;
  }
}
