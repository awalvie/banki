// Install, offline use and updates in a real browser: `just offline`.
// Builds two versions into a temp folder, serves them under a sub-path on a free port,
// and drives Chromium. It stops its server and browser at the end.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { build } from 'vite';

const APP = path.resolve(import.meta.dirname, '..');
const FIXTURE = path.join(APP, 'tests/fixtures/apkg/basic-new.apkg');
const BASE = '/banki/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' };
const MATHS = path.join(APP, 'tests/fixtures/apkg/maths.apkg');
const step = (text) => console.log(`ok  ${text}`);

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-offline-'));
const [one, two, broken] = ['one', 'two', 'broken'].map((name) => path.join(temp, name));
const buildInto = (outDir, version) => build({ root: APP, configFile: path.join(APP, 'vite.config.ts'), logLevel: 'silent', define: { __VERSION__: JSON.stringify(version) }, build: { outDir } });

let root = one;
let server = null;
let port = 0;
const start = () => new Promise((resolve) => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x').pathname;
    const name = url.startsWith(BASE) ? url.slice(BASE.length) || 'index.html' : null;
    const file = name === null ? null : path.join(root, path.normalize(`/${name}`));
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  }).listen(port, () => {
    port = server.address().port;
    resolve();
  });
});
const stop = () => new Promise((resolve) => {
  if (!server?.listening) return resolve();
  server.close(resolve);
  server.closeAllConnections();
});

let browser = null;
const errors = [];
const watch = (page, name) => {
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  // This server is a static host: the request that asks for a banki server fails, as it should.
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url?.endsWith('/api/hello')) errors.push(`${name}: ${m.text()} ${m.location().url ?? ''}`); });
  return page;
};
const text = (page) => page.evaluate(() => document.body.innerText);
const sees = (page, what) => page.waitForFunction((w) => document.body.innerText.includes(w), { timeout: 20000 }, what);
const click = async (page, label) => {
  const el = await page.waitForSelector(`::-p-xpath(//*[self::button or self::a][normalize-space(.)="${label}" or @aria-label="${label}"])`, { visible: true });
  await el.click();
};
/** About is on the Settings page. Ends where it began. */
const version = async (page) => {
  const from = await page.evaluate(() => location.hash);
  await page.evaluate(() => { location.hash = '#/settings'; });
  await click(page, 'About banki');
  const found = await (await page.waitForSelector('.bk-about dd')).evaluate((e) => e.textContent);
  await click(page, 'Close');
  await page.waitForSelector('[role=dialog]', { hidden: true });
  await page.evaluate((hash) => { location.hash = hash; }, from);
  return found;
};
const caches = (page) => page.evaluate(async () => {
  const all = {};
  for (const name of await self.caches.keys()) all[name] = (await (await self.caches.open(name)).keys()).map((r) => r.url);
  return all;
});
/** Imports the maths deck and studies it: the formula is drawn, with the maths font. Ends on the deck list. */
const drawsMaths = async (page) => {
  await click(page, 'Import');
  await (await page.waitForSelector('input[type=file]')).uploadFile(MATHS);
  await sees(page, 'is in.');
  await click(page, 'Back to decks');
  await click(page, 'Maths');
  await page.waitForSelector('[aria-label="Deck menu"]');
  await click(page, 'Study');
  await page.waitForSelector('.bk-face math', { timeout: 20000 });
  await page.waitForFunction(() => [...document.fonts].some((f) => f.family.includes('banki maths') && f.status === 'loaded'), { timeout: 20000 });
  await page.keyboard.press('Escape');
  // Escape goes back in history, which takes a moment. A new address before that would be lost.
  await page.waitForSelector('[aria-label="Deck menu"]');
  await page.evaluate(() => { location.hash = '#/decks'; });
  await page.waitForSelector('.bk-row-name');
};
/** Reload, and wait for the new page. */
const pressReload = (page) => Promise.all([page.waitForNavigation({ waitUntil: 'load' }), click(page, 'Reload')]);
const until = async (check, what) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out: ${what}`);
};

try {
  await buildInto(one, '1.0.0');
  await buildInto(two, '2.0.0');
  // A half-done deploy: the new worker is there, but one file is not the one it lists.
  fs.cpSync(two, broken, { recursive: true });
  fs.appendFileSync(path.join(broken, 'sw.js'), '// broken deploy\n');
  fs.appendFileSync(path.join(broken, 'favicon.svg'), '<!-- not this build -->');
  step('built two versions');

  await start();
  const base = `http://localhost:${port}${BASE}`;
  const host = `http://banki.test:${port}${BASE}`;
  browser = await puppeteer.launch({
    executablePath: process.env.CHROMIUM || execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim(),
    args: ['--no-sandbox', '--host-resolver-rules=MAP banki.test 127.0.0.1'],
    userDataDir: path.join(temp, 'profile'),
  });

  const page = watch(await browser.newPage(), 'tab 1');
  await page.goto(base, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 20000 });
  const [files] = Object.values(await caches(page));
  // The maths scripts are kept too, in any order.
  const script = files.find((url) => /\/index-[^/]*\.js$/.test(url));
  const code = fs.readFileSync(path.join(one, script.slice(base.length)), 'utf8');
  assert.ok(code.includes('data:application/wasm') && code.includes('new Worker'), 'the worker and wasm are in the kept script');
  assert.ok(files.includes(base), 'the page is kept');
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  assert.equal(manifest.display, 'standalone');
  const cdp = await page.createCDPSession();
  const { errors: manifestErrors } = await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifestErrors, []);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors, []);
  step(`first load: worker on, ${files.length} files kept, Chromium can install it`);

  await click(page, 'Import');
  await (await page.waitForSelector('input[type=file]')).uploadFile(FIXTURE);
  await sees(page, 'is in.');
  await click(page, 'Back to decks');
  await page.waitForSelector('.bk-row-name');
  const deckNames = () => page.$$eval('.bk-row-name', (rows) => rows.map((r) => r.textContent.trim()));
  let decks = await deckNames();
  step(`imported ${decks.join(', ')}`);

  await stop();
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.bk-row-name');
  assert.deepEqual(await deckNames(), decks);
  assert.equal(await version(page), '1.0.0');
  await page.evaluate(() => document.fonts.ready);
  step('server off, reload: the app opens and the deck is still there');

  // About links to the licence texts in a new window, which the worker must answer by itself.
  const texts = watch(await browser.newPage(), 'licences');
  await texts.goto(`${base}licences.txt`);
  assert.match(await text(texts), /SIL OPEN FONT LICENSE/);
  await texts.close();
  await page.bringToFront();
  step('server off: the licence texts open');

  // The first card with maths, with the server off: its code and font came with the first visit.
  await drawsMaths(page);
  decks = await deckNames();
  step('server off: a formula is drawn');

  root = broken;
  await start();
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const failed = new Promise((resolve) => registration.addEventListener('updatefound', () => {
      const next = registration.installing;
      next.addEventListener('statechange', () => next.state === 'redundant' && resolve());
    }));
    await registration.update();
    await failed;
  });
  assert.ok(!(await text(page)).includes('New version ready.'));
  assert.equal(Object.keys(await caches(page)).length, 1);
  step('half-done deploy: the new version is dropped, the old one stays');

  root = two;
  await page.reload({ waitUntil: 'load' });
  await sees(page, 'New version ready.');
  assert.equal(await version(page), '1.0.0');
  step('changed build: toast, and the page stays on the old version');

  const other = watch(await browser.newPage(), 'tab 2');
  await other.goto(base, { waitUntil: 'load' });
  await sees(other, 'New version ready.');
  await other.evaluate(() => { window.sameWindow = true; });

  await page.bringToFront();
  await click(page, decks[0]);
  await page.waitForSelector('[aria-label="Deck menu"]');
  await click(page, 'Study');
  await sees(page, 'Show answer');
  await until(async () => !(await text(page)).includes('New version ready.'), 'no toast in review');
  await page.keyboard.press('Escape');
  await sees(page, 'New version ready.');
  step('no toast during a review, back after it');

  await pressReload(page);
  await page.waitForSelector('[aria-label="Settings"]');
  assert.equal(await version(page), '2.0.0');
  assert.ok(!(await text(page)).includes('New version ready.'));
  step('Reload: the new version');

  await other.bringToFront();
  await sees(other, 'New version ready.');
  assert.equal(await other.evaluate(() => window.sameWindow), true, 'tab 2 did not reload by itself');
  assert.equal(await version(other), '1.0.0');
  assert.equal(await other.evaluate(async (url) => (await fetch(url)).ok && !!(await self.caches.match(url)), script), true, 'tab 2 keeps its old files');
  await pressReload(other);
  await other.waitForSelector('[aria-label="Settings"]');
  assert.equal(await version(other), '2.0.0');
  step('tab 2: stays on its version until its own Reload');

  await other.close();
  await page.bringToFront();
  await page.reload({ waitUntil: 'load' });
  await until(async () => Object.keys(await caches(page)).length === 1, 'old version removed');
  await page.evaluate(() => { location.hash = '#/decks'; });
  await page.waitForSelector('.bk-row-name');
  assert.deepEqual(await deckNames(), decks);
  step('one tab left: the old files are gone, the deck is still there');
  // The broken deploy makes the browser log a failed check. That is the point of that step.
  const unexpected = errors.filter((e) => !/integrity|sw\.js|ERR_CONNECTION_REFUSED/i.test(e));
  assert.deepEqual(unexpected, []);

  for (const [name, url] of [['file://', pathToFileURL(path.join(one, 'index.html')).href], ['plain http', host]]) {
    errors.length = 0;
    const context = await browser.createBrowserContext();
    const tab = watch(await context.newPage(), name);
    await tab.goto(url, { waitUntil: 'networkidle0' });
    await sees(tab, 'No decks yet.');
    assert.equal(await tab.$('link[rel=manifest]'), null);
    assert.equal(await tab.evaluate(async () => (location.protocol === 'file:' || !navigator.serviceWorker ? 0 : (await navigator.serviceWorker.getRegistrations()).length)), 0);
    await drawsMaths(tab);
    assert.deepEqual(errors, []);
    await context.close();
    step(`${name}: opens and draws a formula with no errors, no worker`);
  }
} finally {
  await browser?.close();
  await stop();
  fs.rmSync(temp, { recursive: true, force: true });
}
