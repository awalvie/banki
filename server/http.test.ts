import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { MAX_MEDIA_BYTES, MAX_PUSH, MAX_PUSH_BYTES, SYNC_FORMAT } from "../app/src/engine/sync/wire.ts";
import { note, sha256, start } from "./testing.ts";

const status = (response: { status: number; body: unknown }) => [response.status, (response.body as { error?: string } | null)?.error];

test("with no data folder there is no API, and nothing is written", async (t) => {
  const { dir, client } = await start(t, { sync: false });
  const c = client();
  for (const route of ["hello", "rows", "media/find"]) assert.equal((await c.send(route)).status, 404);
  assert.equal((await c.signUp("ann")).status, 404);
  assert.deepEqual(fs.readdirSync(dir), ["web"]);
});

test("hello, sign up, log out, log in", async (t) => {
  const { client, data } = await start(t);
  const c = client();
  const first = await c.send("hello");
  assert.deepEqual(first.body, { banki: 1, format: SYNC_FORMAT, server: data.server, signup: true, user: null, seq: 0 });
  assert.equal(first.headers.get("cache-control"), "no-store");
  assert.equal(first.headers.get("access-control-allow-origin"), null);

  const made = await c.signUp("  Ann ");
  assert.equal(made.status, 201);
  assert.equal(made.body.user.name, "Ann");
  assert.match(made.set!, /^banki_session=[\w-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=15552000$/);
  const token = c.cookie.split("=")[1]!;
  const kept = data.db.prepare("SELECT token_hash FROM session").all();
  assert.deepEqual(kept.map((row) => row.token_hash), [sha256(token)]);
  assert.ok(!String(data.db.prepare("SELECT password FROM user").get()!.password).includes("a good password"));

  const old = c.cookie;
  assert.equal((await c.send("logout", { method: "POST" })).status, 204);
  c.cookie = old;
  assert.deepEqual(status(await c.send("rows")), [401, "signed-out"]);

  const again = await c.logIn("ANN");
  assert.equal(again.status, 200);
  assert.deepEqual(again.body.user, made.body.user);
});

test("the cookie is Secure on https", async (t) => {
  const { client, url } = await start(t);
  const c = client();
  const behindProxy = await c.send("signup", { json: { name: "ann", password: "a good password" }, headers: { "X-Forwarded-Proto": "https" } });
  assert.match(behindProxy.set!, /; Secure$/);
  const browser = await c.send("login", { json: { name: "ann", password: "a good password" }, headers: { Origin: url.replace("http:", "https:") } });
  assert.match(browser.set!, /; Secure$/);
});

test("a name is one name without case and in NFC", async (t) => {
  const { client } = await start(t);
  assert.equal((await client().signUp("Zoë")).status, 201);
  assert.deepEqual(status(await client().signUp("zoë".normalize("NFD"))), [409, "taken"]);
  assert.equal((await client().logIn("ZOË".normalize("NFD"))).status, 200);
});

test("two sign-ups with one name at one time", async (t) => {
  const { client } = await start(t);
  const both = await Promise.all([client().signUp("ann"), client().signUp("Ann")]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
});

test("bad names, bad passwords, bad bodies, closed sign-up", async (t) => {
  const { client } = await start(t);
  const c = client();
  for (const name of ["", "   ", "a".repeat(41), "a\nb"]) assert.deepEqual(status(await c.signUp(name)), [400, "bad-name"]);
  assert.deepEqual(status(await c.signUp("ann", "short12")), [400, "bad-password"]);
  assert.deepEqual(status(await c.signUp("ann", "x".repeat(2000))), [400, "bad-password"]);
  for (const body of ["", "nope", "[]", "null", '{"name":1,"password":"a good password"}']) assert.deepEqual(status(await c.send("signup", { body })), [400, "bad-request"]);
  assert.deepEqual(status(await c.send("signup", { body: "x".repeat(100_000) })), [413, "too-big"]);
  assert.deepEqual(status(await c.send("nothing")), [404, "bad-request"]);

  const closed = await start(t, { signup: false });
  assert.equal((await closed.client().send("hello")).body.signup, false);
  assert.deepEqual(status(await closed.client().signUp("ann")), [403, "closed"]);
});

test("a wrong name and a wrong password give the same answer", async (t) => {
  const { client } = await start(t);
  await client().signUp("ann");
  const wrongPassword = await client().logIn("ann", "not the password");
  const wrongName = await client().logIn("bob", "not the password");
  assert.deepEqual(status(wrongPassword), [401, "wrong"]);
  assert.deepEqual(status(wrongName), [401, "wrong"]);
});

test("too many tries for a name, also at one time", async (t) => {
  const { client } = await start(t);
  await client().signUp("ann");
  const from = (address: string, password = "not the password") => client().send("login", { json: { name: "ann", password }, headers: { "X-Forwarded-For": address } });
  const answers = await Promise.all(Array.from({ length: 14 }, (_, i) => from(`10.0.0.${i}`)));
  assert.equal(answers.filter((r) => r.status === 401).length, 10);
  assert.equal(answers.filter((r) => r.status === 429).length, 4);
  assert.deepEqual(status(await from("10.0.1.1", "a good password")), [429, "slow-down"]);
});

test("too many tries from one address, and right passwords do not count", async (t) => {
  const { client } = await start(t);
  await client().signUp("ann");
  for (let i = 0; i < 12; i++) assert.equal((await client().logIn("ann")).status, 200);
  for (let i = 0; i < 10; i++) assert.equal((await client().logIn(`nobody ${i}`)).status, 401);
  assert.deepEqual(status(await client().logIn("ann")), [429, "slow-down"]);
});

test("change the password: the other sessions end", async (t) => {
  const { client } = await start(t);
  const here = client();
  const there = client();
  await here.signUp("ann");
  await there.logIn("ann");
  assert.deepEqual(status(await here.send("password", { json: { old: "not the password", new: "another password" } })), [401, "wrong"]);
  assert.deepEqual(status(await here.send("password", { json: { old: "a good password", new: "short" } })), [400, "bad-password"]);
  assert.equal((await here.send("password", { json: { old: "a good password", new: "another password" } })).status, 204);
  assert.equal((await here.send("rows")).status, 200);
  assert.equal((await there.send("rows")).status, 401);
  assert.equal((await there.logIn("ann")).status, 401);
  assert.equal((await there.logIn("ann", "another password")).status, 200);
});

test("a session ends after 180 days with no use, and use moves the end", async (t) => {
  const { client, data } = await start(t);
  const c = client();
  await c.signUp("ann");
  const age = (days: number) => data.db.prepare("UPDATE session SET used_at = ?").run(Date.now() - days * 86_400_000);
  age(179);
  const used = await c.send("hello");
  assert.ok(used.body.user);
  assert.match(used.set!, /Max-Age=15552000/);
  age(181);
  assert.equal((await c.send("hello")).body.user, null);
  assert.equal((await c.send("rows")).status, 401);
});

test("every path after login needs a session", async (t) => {
  const { client } = await start(t);
  const c = client();
  const hash = sha256("x");
  for (const route of ["logout", "password", "leave", "rows", "media/find", "media/name"]) assert.deepEqual(status(await c.send(route, { json: {} })), [401, "signed-out"]);
  for (const route of ["rows", `media/${hash}`]) assert.deepEqual(status(await c.send(route)), [401, "signed-out"]);
  assert.equal((await c.send(`media/${hash}`, { method: "PUT", body: "x" })).status, 401);
});

test("a write needs X-Banki and, with an Origin, the same host", async (t) => {
  const { client, url } = await start(t);
  const c = client();
  const signup = (headers: Record<string, string>) => c.send("signup", { json: { name: "ann", password: "a good password" }, headers });
  assert.equal((await signup({ "X-Banki": "" })).status, 403);
  for (const Origin of ["http://evil.example", "null", "http://127.0.0.1:1"]) assert.equal((await signup({ Origin })).status, 403);
  assert.equal((await signup({ Origin: url })).status, 201);
  assert.equal((await c.send("leave", { json: { password: "a good password" }, headers: { Origin: "http://evil.example" } })).status, 403);
  assert.equal((await c.send("hello")).body.user.name, "ann");
});

test("push, pull and paging", async (t) => {
  const { client } = await start(t);
  const c = client();
  await c.signUp("ann");
  const pushed = await c.push([note("a"), note("b"), note("c", 0, { deleted: true, data: null })]);
  assert.deepEqual([pushed.status, pushed.body], [200, { seqs: [1, 2, 3] }]);
  assert.equal((await c.send("hello")).body.seq, 3);

  const first = await c.send("rows?after=0&limit=2");
  assert.deepEqual(first.body.rows.map((r: { key: string; seq: number }) => [r.key, r.seq]), [["a", 1], ["b", 2]]);
  assert.equal(first.body.more, true);
  const rest = await c.send("rows?after=2&limit=2");
  assert.deepEqual(rest.body, { rows: [{ kind: "note", key: "c", seq: 3, changed: 1000, deleted: true, data: null }], more: false });
  assert.deepEqual((await c.send("rows?after=3")).body, { rows: [], more: false });
  for (const query of ["after=-1", "after=x", "limit=0"]) assert.equal((await c.send(`rows?${query}`)).status, 400);
});

test("a large page ends early", async (t) => {
  const { client } = await start(t);
  const c = client();
  await c.signUp("ann");
  const data = { text: "x".repeat(6 * 1024 * 1024) };
  await c.push([note("a", 0, { data }), note("b", 0, { data })]);
  await c.push([note("c", 0, { data })]);
  const first = await c.send("rows");
  assert.deepEqual([first.body.rows.length, first.body.more], [2, true]);
  const rest = await c.send("rows?after=2");
  assert.deepEqual([rest.body.rows.length, rest.body.more], [1, false]);
});

test("an old base is refused, and the same push twice does no harm", async (t) => {
  const { client } = await start(t);
  const c = client();
  await c.signUp("ann");
  const rows = [note("a", 0, { data: { x: 1, y: [{ b: 2, a: 1 }] } })];
  assert.deepEqual((await c.push(rows)).body, { seqs: [1] });
  assert.deepEqual((await c.push(rows)).body, { seqs: [1] });
  // The order of the keys does not make it another row.
  assert.deepEqual((await c.push([note("a", 0, { data: { y: [{ a: 1, b: 2 }], x: 1 } })])).body, { seqs: [1] });
  assert.deepEqual((await c.push([note("a", 1, { changed: 2000 })])).body, { seqs: [2] });
  assert.deepEqual((await c.push([note("a", 1, { changed: 3000 }), note("b")])).body, { seqs: [null, 3] });
  assert.equal((await c.send("rows")).body.rows[0].changed, 2000);
  // Deletes count on too.
  assert.deepEqual((await c.push([note("a", 2, { deleted: true, data: null })])).body, { seqs: [4] });
  // A server that lost this row takes it again.
  assert.deepEqual((await c.push([note("lost", 99)])).body, { seqs: [5] });
});

test("a push with one bad row writes nothing", async (t) => {
  const { client } = await start(t);
  const c = client();
  await c.signUp("ann");
  let deep: unknown = 1;
  for (let i = 0; i < 100; i++) deep = [deep];
  const bad = [
    null,
    { ...note("b"), kind: "user" },
    note(""),
    note("k".repeat(2000)),
    note("a\u0000b"),
    note("\ud800"),
    note("b", -1),
    note("b", 0, { changed: 1.5 }),
    note("b", 0, { deleted: 1 as unknown as boolean }),
    note("b", 0, { data: null }),
    note("b", 0, { data: [] as unknown as Record<string, unknown> }),
    note("b", 0, { deleted: true }),
    note("b", 0, { data: { deep } }),
  ];
  for (const row of bad) assert.deepEqual(status(await c.send("rows", { json: { format: SYNC_FORMAT, rows: [note("a"), row] } })), [400, "bad-request"], JSON.stringify(row)?.slice(0, 80));
  assert.deepEqual(status(await c.send("rows", { json: { format: SYNC_FORMAT + 1, rows: [] } })), [409, "format"]);
  assert.deepEqual(status(await c.send("rows", { json: { rows: [] } })), [400, "bad-request"]);
  assert.deepEqual(status(await c.push(Array.from({ length: MAX_PUSH + 1 }, (_, i) => note(`n${i}`)))), [413, "too-big"]);
  assert.deepEqual((await c.send("rows")).body.rows, []);
});

test("gzip bodies, and a gzip bomb", async (t) => {
  const { client } = await start(t);
  const c = client();
  await c.signUp("ann");
  const gzipped = { "Content-Encoding": "gzip" };
  const body = gzipSync(JSON.stringify({ format: SYNC_FORMAT, rows: [note("a")] }));
  assert.deepEqual((await c.send("rows", { body, headers: gzipped })).body, { seqs: [1] });
  const bomb = gzipSync(Buffer.alloc(MAX_PUSH_BYTES * 4, " "));
  assert.ok(bomb.length < 200_000);
  assert.deepEqual(status(await c.send("rows", { body: bomb, headers: gzipped })), [413, "too-big"]);
  assert.deepEqual(status(await c.send("rows", { body: Buffer.alloc(MAX_PUSH_BYTES + 1, " ") })), [413, "too-big"]);
  assert.deepEqual(status(await c.send("rows", { body: "not gzip", headers: gzipped })), [400, "bad-request"]);
  assert.deepEqual(status(await c.send("rows", { body: body.subarray(0, 20), headers: gzipped })), [400, "bad-request"]);
  assert.deepEqual(status(await c.send("rows", { body, headers: { "Content-Encoding": "br" } })), [400, "bad-request"]);
  // The server still answers.
  assert.equal((await c.send("rows")).body.rows.length, 1);
});

test("two logins cannot see each other's rows or media", async (t) => {
  const { client } = await start(t);
  const ann = client();
  const bob = client();
  await ann.signUp("ann");
  await bob.signUp("bob");
  await ann.push([note("a", 0, { data: { secret: "ann" } })]);
  assert.deepEqual((await bob.send("rows")).body.rows, []);
  // The same key is another row.
  assert.deepEqual((await bob.push([note("a", 0, { data: { secret: "bob" } })])).body, { seqs: [1] });
  assert.equal((await ann.send("rows")).body.rows[0].data.secret, "ann");

  const { hash } = await ann.putMedia(Buffer.from("ann's picture"));
  await ann.send("media/name", { json: { name: "cat.png", hash } });
  assert.deepEqual((await bob.send("media/find", { json: { names: ["cat.png"] } })).body, { files: {} });
  assert.equal((await bob.send(`media/${hash}`)).status, 404);
  // To know the hash and name it is not to have the bytes.
  assert.deepEqual((await bob.send("media/name", { json: { name: "cat.png", hash } })).body, { hash });
  assert.deepEqual((await bob.send("media/find", { json: { names: ["cat.png"] } })).body, { files: {} });
  assert.equal((await bob.send(`media/${hash}`)).status, 404);
});

test("media: put, get, names", async (t) => {
  const { client, dir } = await start(t);
  const c = client();
  await c.signUp("ann");
  const bytes = Buffer.from("<script>alert(1)</script>");
  const hash = sha256(bytes);
  assert.deepEqual((await c.send("media/name", { json: { name: "a.svg", hash } })).body, { hash });
  // Named, but the bytes did not arrive: not on the server.
  assert.deepEqual((await c.send("media/find", { json: { names: ["a.svg"] } })).body, { files: {} });
  assert.equal((await c.putMedia(bytes)).status, 204);
  assert.equal((await c.putMedia(bytes)).status, 204);
  assert.deepEqual((await c.send("media/find", { json: { names: ["a.svg", "b.svg", "__proto__"] } })).body, { files: { "a.svg": hash } });
  // The first claim keeps the name.
  assert.deepEqual((await c.send("media/name", { json: { name: "a.svg", hash: sha256("other") } })).body, { hash });

  const got = await c.send(`media/${hash}`);
  assert.deepEqual(got.bytes, bytes);
  assert.equal(got.headers.get("content-type"), "application/octet-stream");
  assert.equal(got.headers.get("x-content-type-options"), "nosniff");
  assert.match(got.headers.get("content-security-policy")!, /sandbox/);

  const zipped = Buffer.from("sent with gzip");
  assert.equal((await c.send(`media/${sha256(zipped)}`, { method: "PUT", body: gzipSync(zipped), headers: { "Content-Encoding": "gzip" } })).status, 204);
  assert.deepEqual((await c.send(`media/${sha256(zipped)}`)).bytes, zipped);

  assert.deepEqual(status(await c.send(`media/${sha256("x")}`, { method: "PUT", body: "y" })), [400, "bad-hash"]);
  assert.equal((await c.send(`media/${sha256("x")}`)).status, 404);
  assert.equal((await c.send("media/..%2Fbanki.db")).status, 404);
  for (const json of [{ name: "", hash }, { name: "a", hash: "../x" }, { hash }]) assert.equal((await c.send("media/name", { json })).status, 400);
  assert.equal((await c.send("media/find", { json: { names: [1] } })).status, 400);
  assert.deepEqual(fs.readdirSync(path.join(dir, "data", "media", "tmp")), []);
});

test("media that is too large is refused before it is read", async (t) => {
  const { client, url } = await start(t);
  const c = client();
  await c.signUp("ann");
  const answer = await new Promise<number>((resolve, reject) => {
    const req = http.request(`${url}/api/media/${sha256("x")}`, { method: "PUT", headers: { "X-Banki": "1", Cookie: c.cookie, "Content-Length": MAX_MEDIA_BYTES + 1 } });
    req.on("response", (res) => {
      resolve(res.statusCode!);
      req.destroy();
    });
    req.on("error", reject);
    req.write("x");
  });
  assert.equal(answer, 413);
});

test("delete the login: its rows, sessions and media that nobody else has", async (t) => {
  const { client, dir, data } = await start(t);
  const ann = client();
  const there = client();
  const bob = client();
  const first = await ann.signUp("ann");
  await there.logIn("ann");
  await bob.signUp("bob");
  await ann.push([note("a")]);
  const own = await ann.putMedia(Buffer.from("only ann"));
  const both = await ann.putMedia(Buffer.from("both"));
  await bob.putMedia(Buffer.from("both"));
  await ann.send("media/name", { json: { name: "a", hash: own.hash } });

  assert.deepEqual(status(await ann.send("leave", { json: { password: "not the password" } })), [401, "wrong"]);
  assert.equal((await ann.send("leave", { json: { password: "a good password" } })).status, 204);
  assert.equal((await there.send("rows")).status, 401);
  assert.equal((await client().logIn("ann")).status, 401);
  assert.deepEqual(fs.readdirSync(path.join(dir, "data", "media")).sort(), [both.hash, "tmp"].sort());
  assert.deepEqual((await bob.send(`media/${both.hash}`)).bytes, Buffer.from("both"));
  for (const table of ["row", "media_name"]) assert.equal(data.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n, 0);

  // The name is free, and the new login is another one.
  const second = await client().signUp("ann");
  assert.equal(second.status, 201);
  assert.notEqual(second.body.user.id, first.body.user.id);
  assert.equal(second.body.seq, 0);
});

test("large answers are gzipped", async (t) => {
  const { client } = await start(t);
  const c = client();
  await c.signUp("ann");
  await c.push([note("a", 0, { data: { text: "x".repeat(5000) } })]);
  const answer = await c.send("rows");
  assert.equal(answer.headers.get("content-encoding"), "gzip");
  assert.equal(answer.body.rows[0].data.text.length, 5000);
});
