import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { MAX_NAME_LENGTH, MIN_PASSWORD } from "../app/src/engine/sync/wire.ts";
import { transaction, type Data } from "./db.ts";
import { badRequest, HttpError, isObject, signedOut } from "./errors.ts";

export const SESSION_MS = 180 * 24 * 60 * 60 * 1000;
/** A session in use gets a new end date at most this often. */
const TOUCH_MS = 24 * 60 * 60 * 1000;
const MAX_PASSWORD = 1024;

export type User = { id: string; name: string };
export type Session = { user: User; tokenHash: string; /** The cookie needs a new end date. */ renew: boolean };

// ---------------------------------------------------------------- names and passwords

/** The name as it is kept and shown, or null when it cannot be a name. */
export function cleanName(name: string): string | null {
  const clean = name.normalize("NFC").trim();
  if (!clean || [...clean].length > MAX_NAME_LENGTH || /[\p{Cc}\p{Cs}]/u.test(clean)) return null;
  return clean;
}

/** Two names with the same key are the same name. */
const nameKey = (name: string) => name.normalize("NFC").trim().toLowerCase().normalize("NFC");

const goodPassword = (password: string) => password.length <= MAX_PASSWORD && [...password.normalize("NFC")].length >= MIN_PASSWORD;

const SCRYPT = { N: 2 ** 15, r: 8, p: 1 };
/** The most hashes that can wait at one time. */
const MAX_HASHING = 32;
let hashing = 0;

async function derive(password: string, salt: Buffer, { N, r, p }: typeof SCRYPT): Promise<Buffer> {
  if (hashing >= MAX_HASHING) throw new HttpError(429, "slow-down");
  hashing++;
  try {
    return await new Promise((resolve, reject) => {
      scrypt(password.normalize("NFC"), salt, 32, { N, r, p, maxmem: 256 * N * r }, (error, key) => (error ? reject(error) : resolve(key)));
    });
  } finally {
    hashing--;
  }
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64"), key.toString("base64")].join("$");
}

async function matches(password: string, stored: string): Promise<boolean> {
  const [, N, r, p, salt, key] = stored.split("$");
  const made = await derive(password, Buffer.from(salt!, "base64"), { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(made, Buffer.from(key!, "base64"));
}

// An unknown name takes as long as a wrong password: it is compared with this.
let dummy: Promise<string> | undefined;
const nobody = () => (dummy ??= hashPassword(randomBytes(16).toString("hex")));

// ---------------------------------------------------------------- limits on tries

const WINDOW_MS = 15 * 60 * 1000;
const MAX_TRIES = 10;
/** The most names and addresses that are remembered. The one not used for the longest time goes first. */
const MAX_KEYS = 10_000;

/** Counts wrong passwords for each name and each address. */
export function limiter(now: () => number = Date.now) {
  const tries = new Map<string, number[]>();
  return {
    get size() {
      return tries.size;
    },
    /**
     * Counts one try before the password is checked, so that many tries at one time cannot pass the limit.
     * Call the result when the password was right: then the try does not count.
     */
    take(...keys: string[]): () => void {
      const at = now();
      const recent = keys.map((key) => (tries.get(key) ?? []).filter((t) => t > at - WINDOW_MS));
      if (recent.some((list) => list.length >= MAX_TRIES)) throw new HttpError(429, "slow-down");
      keys.forEach((key, i) => {
        tries.delete(key);
        tries.set(key, [...recent[i]!, at]);
      });
      while (tries.size > MAX_KEYS) tries.delete(tries.keys().next().value!);
      return () => {
        for (const key of keys) {
          const list = tries.get(key);
          const i = list?.indexOf(at) ?? -1;
          if (i >= 0) list!.splice(i, 1);
          if (list?.length === 0) tries.delete(key);
        }
      };
    },
  };
}

export type Limiter = ReturnType<typeof limiter>;

// ---------------------------------------------------------------- sessions

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** A new session. The result is the token: only its SHA-256 is kept. */
export function startSession({ db }: Data, userId: string): string {
  const token = randomBytes(32).toString("base64url");
  db.prepare("DELETE FROM session WHERE used_at < ?").run(Date.now() - SESSION_MS);
  db.prepare("INSERT INTO session (token_hash, user_id, used_at) VALUES (?, ?, ?)").run(sha256(token), userId, Date.now());
  return token;
}

export function findSession({ db }: Data, token: string | undefined): Session | null {
  if (!token) return null;
  const tokenHash = sha256(token);
  const found = db.prepare("SELECT user.id, user.name, session.used_at FROM session JOIN user ON user.id = session.user_id WHERE token_hash = ?").get(tokenHash);
  if (!found) return null;
  const now = Date.now();
  const used = Number(found.used_at);
  if (used < now - SESSION_MS) {
    endSession({ db }, tokenHash);
    return null;
  }
  const renew = used < now - TOUCH_MS;
  if (renew) db.prepare("UPDATE session SET used_at = ? WHERE token_hash = ?").run(now, tokenHash);
  return { user: { id: String(found.id), name: String(found.name) }, tokenHash, renew };
}

export function endSession({ db }: Pick<Data, "db">, tokenHash: string): void {
  db.prepare("DELETE FROM session WHERE token_hash = ?").run(tokenHash);
}

// ---------------------------------------------------------------- logins

function strings<K extends string>(body: unknown, ...names: K[]): Record<K, string> {
  if (!isObject(body) || names.some((name) => typeof body[name] !== "string")) throw badRequest();
  return body as Record<K, string>;
}

export async function signUp(data: Data, body: unknown): Promise<User> {
  const { name, password } = strings(body, "name", "password");
  const clean = cleanName(name);
  if (!clean) throw new HttpError(400, "bad-name");
  if (!goodPassword(password)) throw new HttpError(400, "bad-password");
  const key = nameKey(clean);
  const taken = () => data.db.prepare("SELECT 1 FROM user WHERE name_key = ?").get(key) !== undefined;
  if (taken()) throw new HttpError(409, "taken");
  const hash = await hashPassword(password);
  if (taken()) throw new HttpError(409, "taken"); // made while we were hashing
  const user = { id: randomUUID(), name: clean };
  data.db.prepare("INSERT INTO user (id, name, name_key, password, created_at) VALUES (?, ?, ?, ?, ?)").run(user.id, clean, key, hash, Date.now());
  return user;
}

export async function logIn(data: Data, tries: Limiter, address: string, body: unknown): Promise<User> {
  const { name, password } = strings(body, "name", "password");
  const key = nameKey(name).slice(0, 2 * MAX_NAME_LENGTH);
  const right = tries.take(`name ${key}`, `address ${address}`);
  const find = () => data.db.prepare("SELECT id, name, password FROM user WHERE name_key = ?").get(key);
  const found = cleanName(name) ? find() : undefined;
  const ok = await matches(password.slice(0, MAX_PASSWORD), found ? String(found.password) : await nobody());
  // The password or the login can change while we are hashing.
  if (!ok || !found || find()?.password !== found.password) throw new HttpError(401, "wrong");
  right();
  return { id: String(found.id), name: String(found.name) };
}

/** Checks the password of a person who is signed in. Returns what is kept of it. */
async function confirm(data: Data, tries: Limiter, address: string, user: User, password: string): Promise<string> {
  const right = tries.take(`name ${nameKey(user.name)}`, `address ${address}`);
  const find = () => data.db.prepare("SELECT password FROM user WHERE id = ?").get(user.id)?.password as string | undefined;
  const stored = find();
  if (stored === undefined) throw signedOut();
  if (!(await matches(password.slice(0, MAX_PASSWORD), stored)) || find() !== stored) throw new HttpError(401, "wrong");
  right();
  return stored;
}

export async function changePassword(data: Data, tries: Limiter, address: string, session: Session, body: unknown): Promise<void> {
  const { old, new: next } = strings(body, "old", "new");
  const stored = await confirm(data, tries, address, session.user, old);
  if (!goodPassword(next)) throw new HttpError(400, "bad-password");
  const hash = await hashPassword(next);
  transaction(data.db, () => {
    const { changes } = data.db.prepare("UPDATE user SET password = ? WHERE id = ? AND password = ?").run(hash, session.user.id, stored);
    if (!changes) throw new HttpError(401, "wrong");
    data.db.prepare("DELETE FROM session WHERE user_id = ? AND token_hash <> ?").run(session.user.id, session.tokenHash);
  });
}

/** For `banki password <name>`: sets a new password and ends every session. False: no such name. */
export async function resetPassword(data: Data, name: string, password: string): Promise<boolean> {
  if (!goodPassword(password)) throw new HttpError(400, "bad-password");
  const hash = await hashPassword(password);
  return transaction(data.db, () => {
    const found = data.db.prepare("SELECT id FROM user WHERE name_key = ?").get(nameKey(name));
    if (!found) return false;
    data.db.prepare("UPDATE user SET password = ? WHERE id = ?").run(hash, String(found.id));
    data.db.prepare("DELETE FROM session WHERE user_id = ?").run(String(found.id));
    return true;
  });
}

/** Checks the password for `leave`. The caller then deletes the login. */
export async function confirmLeave(data: Data, tries: Limiter, address: string, user: User, body: unknown): Promise<void> {
  const { password } = strings(body, "password");
  await confirm(data, tries, address, user, password);
}
