// The server as a program: restart, stop and the `password` command.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { client, folder, note, webRoot } from "./testing.ts";

const MAIN = path.join(import.meta.dirname, "main.ts");

function banki(env: Record<string, string>, ...args: string[]) {
  return spawn(process.execPath, ["--disable-warning=ExperimentalWarning", MAIN, ...args], { env: { PATH: process.env.PATH, ...env }, stdio: "pipe" });
}

const ended = (child: ChildProcess) => new Promise<number | null>((resolve) => (child.exitCode === null ? child.once("exit", resolve) : resolve(child.exitCode)));

async function output(child: ReturnType<typeof banki>, input = "") {
  let text = "";
  child.stdout.on("data", (chunk) => (text += chunk));
  child.stderr.on("data", (chunk) => (text += chunk));
  child.stdin.end(input);
  return { code: await ended(child), text };
}

async function serve(t: TestContext, env: Record<string, string>) {
  const child = banki({ ...env, PORT: "0" });
  t.after(() => void child.kill("SIGKILL"));
  let log = "";
  child.stderr.on("data", (chunk) => (log += chunk));
  const url = await new Promise<string>((resolve, reject) => {
    child.stdout.on("data", (chunk) => {
      log += chunk;
      const found = /http:\/\/localhost:\d+/.exec(log);
      if (found) resolve(found[0].replace("localhost", "127.0.0.1"));
    });
    child.once("exit", () => reject(new Error(log)));
  });
  const stop = async () => {
    child.kill("SIGTERM");
    assert.equal(await ended(child), 0, log);
    return log;
  };
  return { url, stop };
}

test("SIGTERM stops the server, and a restart keeps data and sessions", async (t) => {
  const dir = folder(t);
  const env = { BANKI_ROOT: webRoot(dir), BANKI_DATA: path.join(dir, "data") };
  const first = await serve(t, env);
  const before = client(first.url);
  const made = await before.signUp("Secretname");
  await before.push([note("a", 0, { data: { text: "card text" } })]);
  const { hash } = await before.putMedia(Buffer.from("picture"));
  await before.logIn("Secretname", "a wrong password");
  const log = await first.stop();
  // No names, passwords or card text in the log.
  assert.doesNotMatch(log, /Secretname|password|card text/i);

  const second = await serve(t, env);
  const after = client(second.url);
  after.cookie = before.cookie;
  const hello = await after.send("hello");
  assert.deepEqual([hello.body.server, hello.body.user, hello.body.seq], [made.body.server, made.body.user, 1]);
  assert.equal((await after.send("rows")).body.rows[0].data.text, "card text");
  assert.equal((await after.send(`media/${hash}`)).bytes.toString(), "picture");
  await second.stop();
});

test("banki password sets a new password and ends the sessions", async (t) => {
  const dir = folder(t);
  const env = { BANKI_ROOT: webRoot(dir), BANKI_DATA: path.join(dir, "data") };
  assert.equal((await output(banki({}, "password", "ann"))).code, 1);
  assert.equal((await output(banki(env, "password", "ann"), "another password\n")).code, 1);

  const server = await serve(t, env);
  const c = client(server.url);
  await c.signUp("Ann");
  assert.match((await output(banki(env, "password", "nobody"), "another password\n")).text, /no login with that name/);
  assert.match((await output(banki(env, "password", "ann"), "short\n")).text, /8 characters/);
  // The server runs at the same time.
  const done = await output(banki(env, "password", "ANN"), "another password\n");
  assert.equal(done.code, 0, done.text);
  assert.equal((await c.send("rows")).status, 401);
  assert.equal((await c.logIn("ann")).status, 401);
  assert.equal((await c.logIn("ann", "another password")).status, 200);
  await server.stop();
});

test("usage", async () => {
  for (const args of [["password"], ["password", "a", "b"], ["serve"]]) assert.match((await output(banki({}, ...args))).text, /usage/);
  assert.match((await output(banki({}))).text, /BANKI_ROOT/);
});
