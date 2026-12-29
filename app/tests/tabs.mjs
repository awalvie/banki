// Two real tabs, and what banki keeps and loads in a real browser: `just tabs`. It builds into a temp folder, so it never
// tests an old build or shares `dist` with another check. It serves that on a free port, starts its own browser and stops
// both at the end.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { build } from 'vite';

const APP = path.resolve(import.meta.dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-tabs-'));
const dist = path.join(temp, 'dist');
await build({ root: APP, configFile: path.join(APP, 'vite.config.ts'), logLevel: 'silent', build: { outDir: dist } });
const fx = (name) => path.join(APP, 'tests/fixtures/apkg', name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
});
const server = await listen((req, res) => {
  const file = path.join(dist, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (!file.startsWith(dist) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
// Another host: nothing may ever reach it.
const hits = [];
const spy = await listen((req, res) => { hits.push(req.url); res.writeHead(404).end(); });
const base = `http://localhost:${server.address().port}/`;
// A host name on plain http is not a secure context: no navigator.locks and no OPFS, as on the owner's own host.
const plain = `http://banki.test:${server.address().port}/`;
const elsewhere = `http://127.0.0.1:${spy.address().port}`;

const downloads = path.join(temp, 'downloads');
fs.mkdirSync(downloads);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM || execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim(),
  args: ['--no-sandbox', '--host-resolver-rules=MAP banki.test 127.0.0.1'],
});
const stop = async () => {
  await browser.close();
  server.close();
  spy.close();
  fs.rmSync(temp, { recursive: true, force: true });
};
const watchdog = setTimeout(() => { console.error('tabs: took too long'); void stop().then(() => process.exit(1)); }, 90_000);

// Runs a line in the store worker before banki does.
const inWorker = (line) => `(() => {
  const Real = window.Worker;
  window.Worker = class extends Real {
    constructor(url, opts) {
      const script = new XMLHttpRequest();
      script.open('GET', url, false);
      script.send();
      super(URL.createObjectURL(new Blob([${JSON.stringify(line)} + '\\n', script.responseText], { type: 'text/javascript' })), opts);
    }
  };
})();`;
// A browser with no OPFS, but in a secure context. This is how an older banki's second tab, and a browser before it had
// OPFS, come to keep decks in IndexedDB.
const NO_OPFS = inWorker('Object.defineProperty(navigator.storage, "getDirectory", { value: undefined });');
const NO_IDB = inWorker('Object.defineProperty(self, "indexedDB", { value: undefined });');

// Keeps the store worker, so a test can talk to it as the page does. `__ask` answers 'no answer' after 3 seconds.
const HOOK = `(() => {
  const Real = window.Worker;
  window.Worker = class extends Real { constructor(url, opts) { super(url, opts); window.__store = this; } };
  let id = 1e9;
  window.__ask = (message) => new Promise((done) => {
    const mine = ++id;
    const hear = (e) => e.data.id === mine && done(e.data.ok ? 'saved' : e.data.error.name);
    window.__store.addEventListener('message', hear);
    window.__store.postMessage({ ...message, id: mine });
    setTimeout(() => done('no answer'), 3000);
  });
})();`;

const LOCKED = 'banki is open in another tab.';
const APART = 'Some of your decks are not in this list.';
const text = (page) => page.evaluate(() => document.body.innerText);
// Poll on a timer: a tab in the background draws no frames.
const waitText = (page, re) => page.waitForFunction((source) => new RegExp(source).test(document.body.innerText), { timeout: 30_000, polling: 100 }, re.source)
  .catch(async () => { throw new Error(`no ${re} on the page, which shows: ${(await text(page)).replace(/\s+/g, ' ').slice(0, 200)}`); });
const expect = (ok, what) => { if (!ok) throw new Error(what); };

/** A tab on the decks screen, once it has something to show. */
async function open(context, { url = base, script } = {}) {
  const page = await context.newPage();
  page.problems = [];
  // These servers are static hosts: the one request that asks for a banki server fails, as it should.
  page.on('console', (m) => m.type() === 'error' && !m.location().url?.endsWith('/api/hello') && page.problems.push(m.text()));
  page.on('pageerror', (e) => page.problems.push(e?.message ?? String(e)));
  if (script) await page.evaluateOnNewDocument(script);
  await page.goto(url);
  await settled(page);
  return page;
}
const settled = (page) => page.waitForFunction((locked) => document.querySelector('.bk-row, .bk-empty h2') || document.body.innerText.includes(locked), { timeout: 30_000, polling: 100 }, LOCKED)
  .catch(async () => { throw new Error(`no decks screen after 30 s; the page shows: "${(await text(page)).replace(/\s+/g, ' ').slice(0, 200)}"; errors: ${JSON.stringify(page.problems ?? [])}`); });
const toDecks = async (page) => {
  await page.evaluate(() => { location.hash = '#/decks'; });
  await settled(page);
};
async function importDeck(page, name) {
  await page.evaluate(() => { location.hash = '#/import'; });
  await (await page.waitForSelector('input[type=file]')).uploadFile(fx(name));
  await waitText(page, /is in\.|are in\./);
  await toDecks(page);
}
const press = async (page, label) => {
  const pressed = await page.evaluate((label) => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
    button?.click();
    return !!button;
  }, label);
  expect(pressed, `no button "${label}"`);
};

/**
 * A tab on plain http that does not wait long for the lock of a tab that is gone, and has the decks of `basic-new`.
 * The lock asks for 1.5 s, and gives up on a stuck tab after 4 s (`tab-lock.ts`). A slow computer needs seconds only to
 * load the page, so a tab with no lock in its way is timed first, and only the extra time counts.
 */
async function opensSoon(context, after) {
  const free = await browser.createBrowserContext();
  const time = async (work) => { const start = Date.now(); const page = await work(); return { page, took: Date.now() - start }; };
  const alone = await time(() => open(free, { url: plain, script: HOOK }));
  await free.close();
  const { page, took } = await time(() => open(context, { url: plain, script: HOOK }));
  const waited = took - alone.took;
  expect(waited < 3000, `after ${after} it waited ${waited} ms for the lock (${took} ms to open, ${alone.took} ms with no lock)`);
  await waitText(page, /Norsk/);
  return page;
}
const rows = (page) => page.evaluate(() => document.querySelectorAll('.bk-row').length);
/** Writes a deck through the store, as the engine would. */
const write = (name) => ({ op: 'run', sql: "INSERT INTO deck (name, emoji, cover, new_per_day, created_at) VALUES (?, '', 'sun', 20, 0)", params: [name] });

/** A new deck, and its Add card sheet. */
async function newCard(page) {
  await page.evaluate(() => { location.hash = '#/decks'; });
  await settled(page);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /new deck/i.test(b.textContent)).click());
  await page.waitForSelector('[role=dialog] input');
  await page.keyboard.type('Huset');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[role=dialog] textarea');
}

/**
 * Gives the editor a picture that the page draws itself, by `how`: a paste, a drop on the side, or a drop beside the
 * fields. Gives the size of its file.
 */
const give = (page, how, { type, width, height, clear = false }) => page.evaluate(async (how, type, width, height, clear) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  // Noise, so the file is as heavy as a photo.
  const image = context.createImageData(width, height);
  for (let i = 0; i < image.data.length; i++) image.data[i] = i % 4 === 3 ? 255 : (i * 2654435761) >>> 13;
  context.putImageData(image, 0, 0);
  if (clear) context.clearRect(0, 0, width / 2, height);
  const blob = await new Promise((done) => canvas.toBlob(done, type, 0.95));
  const data = new DataTransfer();
  data.items.add(new File([blob], 'photo', { type }));
  if (how === 'paste') document.querySelector('[data-side=front] textarea').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  else {
    const target = document.querySelector(how === 'drop' ? '[data-side=back] textarea' : '.bk-overlay');
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
  }
  return blob.size;
}, how, type, width, height, clear);

/** Each picture under `selector`, once all have loaded: its size, its kind and the alpha of its first pixel. */
const pictures = async (page, selector, count) => {
  await page.waitForFunction((s, n) => document.querySelectorAll(s).length === n && [...document.querySelectorAll(s)].every((i) => i.complete && i.naturalWidth), { polling: 100, timeout: 15_000 }, selector, count);
  return page.$$eval(selector, (all) => Promise.all(all.map(async (img) => {
    const blob = await (await fetch(img.src)).blob();
    const context = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight }).getContext('2d');
    context.drawImage(img, 0, 0);
    return { width: img.naturalWidth, height: img.naturalHeight, type: blob.type, bytes: blob.size, alpha: context.getImageData(0, 0, 1, 1).data[3] };
  })));
};

/** Pastes a big photo, drops a small see-through PNG and a GIF, saves, and looks at what was stored. */
async function addsPictures(context, options, { reload = true } = {}) {
  const page = await open(context, options);
  await newCard(page);
  const photo = await give(page, 'paste', { type: 'image/jpeg', width: 3000, height: 2000 });
  await page.waitForSelector('.bk-pic', { timeout: 15_000 });
  await give(page, 'drop', { type: 'image/png', width: 300, height: 200, clear: true });
  await page.waitForSelector('[data-side=back] .bk-pic', { timeout: 15_000 });
  await give(page, 'beside', { type: 'image/png', width: 2000, height: 100, clear: true });
  await page.waitForFunction(() => document.querySelectorAll('[data-side=back] .bk-pic').length === 2, { polling: 100, timeout: 15_000 });
  await press(page, 'Save');
  await waitText(page, /Card saved/);
  expect(!/Imported|isn't an Anki deck|Reading/.test(await text(page)), 'a drop on the editor started an import');
  if (reload) {
    await page.reload();
    await settled(page).catch(() => undefined);
  }
  await page.evaluate(() => { location.hash = '#/decks'; });
  await settled(page);
  await page.evaluate(() => document.querySelector('.bk-row-actions button[aria-label="Study Huset"]').click());
  await waitText(page, /Show answer/);
  const [front] = await pictures(page, '.bk-face .bk-word img', 1);
  expect(front.width === 1600 && front.height === 1067 && front.type === 'image/jpeg' && front.bytes < photo, `the photo of ${photo} bytes is ${JSON.stringify(front)}`);
  await page.keyboard.press(' ');
  const [small, wide] = await pictures(page, '.bk-face .bk-answer img', 2);
  expect(small.width === 300 && small.type === 'image/png' && small.alpha === 0, `the small PNG is ${JSON.stringify(small)}`);
  expect(wide.width === 1600 && wide.height === 80 && wide.type === 'image/png' && wide.alpha === 0, `the wide PNG is ${JSON.stringify(wide)}`);
  expect(page.problems.length === 0, page.problems.join(' | '));
}

const tests = {
  'pictures: pasted and dropped, made smaller and kept (OPFS)': (context) => addsPictures(context),
  'pictures: pasted and dropped, made smaller and kept (plain http, IndexedDB)': (context) => addsPictures(context, { url: plain }),
  'pictures: pasted and dropped, made smaller and shown (plain http, memory)': (context) => addsPictures(context, { url: plain, script: NO_IDB }, { reload: false }),

  async 'pictures: a cancelled editor stores nothing'(context) {
    const page = await open(context, { script: HOOK });
    await newCard(page);
    await give(page, 'paste', { type: 'image/png', width: 100, height: 100 });
    await page.waitForSelector('.bk-pic', { timeout: 15_000 });
    await press(page, 'Cancel');
    await press(page, 'Discard');
    await sleep(300);
    const stored = await page.evaluate(() => new Promise((done) => {
      window.__store.addEventListener('message', (e) => e.data.id === 3e9 && done(e.data.value[0].n));
      window.__store.postMessage({ id: 3e9, op: 'all', sql: 'SELECT COUNT(*) AS n FROM media' });
    }));
    expect(stored === 0, `${stored} files are stored`);
  },

  async 'plain http: of two tabs that start at once, one has the decks'(context) {
    const pages = await Promise.all([open(context, { url: plain }), open(context, { url: plain })]);
    const seen = await Promise.all(pages.map(text));
    const locked = seen.filter((t) => t.includes(LOCKED)).length;
    expect(locked === 1, `${locked} of 2 tabs are locked`);
  },

  async 'plain http: a second tab says so, and a reload or a closed tab gives the decks on'(context) {
    let first = await open(context, { url: plain });
    expect(!(await first.evaluate(() => isSecureContext || !!navigator.locks)), 'banki.test is not plain http here');
    await importDeck(first, 'basic-new.apkg');
    const second = await open(context, { url: plain, script: HOOK });
    expect((await text(second)).includes(LOCKED), 'the second tab is not locked');
    expect((await second.evaluate((m) => window.__ask(m), write('second'))) !== 'saved', 'the locked tab can write');
    await press(second, 'Try again');
    await sleep(2500);
    await settled(second);
    expect((await text(second)).includes(LOCKED), 'Try again opened a second copy');
    const start = Date.now();
    await first.reload();
    await settled(first);
    expect(Date.now() - start < 3500 && (await rows(first)) > 0, `the reload shows: ${await text(first)}`);
    await first.close();
    first = await opensSoon(context, 'a close');
  },

  async 'plain http: a killed tab does not lock the next one out'(context) {
    const first = await open(context, { url: plain });
    await importDeck(first, 'basic-new.apkg');
    // The renderer dies: no pagehide, no goodbye.
    const session = await first.createCDPSession();
    void session.send('Page.crash').catch(() => undefined);
    await sleep(300);
    await opensSoon(context, 'a crash');
  },

  async 'plain http: a tab that sleeps loses the decks, and writes nothing when it wakes'(context) {
    const first = await open(context, { url: plain, script: HOOK });
    await importDeck(first, 'basic-new.apkg');
    // A write that waits for the tab to wake.
    await first.evaluate((m) => { window.__late = new Promise((done) => setTimeout(() => done(window.__ask(m)), 500)); }, write('asleep'));
    const session = await first.createCDPSession();
    await session.send('Page.setWebLifecycleState', { state: 'frozen' });
    const second = await opensSoon(context, 'a freeze');
    expect((await second.evaluate((m) => window.__ask(m), write('awake'))) === 'saved', 'the new tab cannot write');
    await session.send('Page.setWebLifecycleState', { state: 'active' });
    await waitText(first, new RegExp(LOCKED));
    const late = await first.evaluate(() => window.__late);
    expect(late !== 'saved', 'the tab that woke up reports its write as saved');
    await second.reload();
    await settled(second);
    await waitText(second, /awake/);
    expect(!/asleep/.test(await text(second)), 'the tab that woke up wrote a deck');
  },

  // The check in the write transaction alone: the owner changes and no message says so.
  async 'plain http: a rating after another tab took over is not saved, and the tab says so'(context) {
    const page = await open(context, { url: plain, script: HOOK });
    await importDeck(page, 'basic-new.apkg');
    const reviews = () => page.evaluate(() => new Promise((done) => {
      const id = ++window.__count;
      window.__store.addEventListener('message', (e) => e.data.id === id && done(e.data.value?.[0].n));
      window.__store.postMessage({ id, op: 'all', sql: 'SELECT COUNT(*) AS n FROM review' });
    }));
    await page.evaluate(() => { window.__count = 2e9; });
    const before = await reviews();
    await page.evaluate(() => document.querySelector('.bk-row-actions button[aria-label^="Study"]').click());
    await waitText(page, /Show answer/);
    await page.keyboard.press(' ');
    await waitText(page, /Again/);
    await page.evaluate(() => new Promise((done, fail) => {
      const req = indexedDB.open('banki');
      req.onsuccess = () => {
        const tx = req.result.transaction('blocks', 'readwrite');
        tx.objectStore('blocks').put({ path: ' banki-tab', offset: 0, version: 0, owner: 'another tab' });
        tx.oncomplete = () => done(req.result.close());
        tx.onabort = () => fail(tx.error);
      };
    }));
    await page.keyboard.press('3');
    await waitText(page, new RegExp(LOCKED));
    await page.reload();
    await toDecks(page);
    await page.evaluate(() => { window.__count = 2e9; });
    const after = await reviews();
    expect(after === before, `${after - before} ratings were saved`);
  },

  async 'plain http with no IndexedDB keeps decks in memory and says so'(context) {
    const page = await open(context, { url: plain, script: NO_IDB });
    await waitText(page, /Decks aren't saved in this window/);
  },

  async 'a second tab says so, and Try again opens the decks once the first tab is closed'(context) {
    const first = await open(context);
    await importDeck(first, 'basic-new.apkg');
    const second = await open(context);
    const seen = await text(second);
    expect(seen.includes(LOCKED), `the second tab shows: ${seen.replace(/\s+/g, ' ')}`);
    expect(!/No decks yet|Import from Anki/.test(seen), 'the second tab offers to work in it');
    // Still locked while the first tab lives.
    await press(second, 'Try again');
    await sleep(3000);
    await settled(second);
    expect((await text(second)).includes(LOCKED), 'Try again opened a second copy');
    await first.close();
    await press(second, 'Try again');
    await sleep(500);
    await waitText(second, /Norsk/);
  },

  async 'a reload, or a tab that just closed, opens the decks'(context) {
    let page = await open(context);
    await importDeck(page, 'basic-new.apkg');
    for (let i = 0; i < 3; i++) {
      await page.reload();
      await settled(page);
      expect(!(await text(page)).includes(LOCKED), 'a reload says "another tab"');
      await waitText(page, /Norsk/);
    }
    const next = context.newPage();
    void page.close();
    page = await next;
    await page.goto(base);
    await settled(page);
    await waitText(page, /Norsk/);
  },

  async 'decks left in IndexedDB are copied to OPFS when banki has none there'(context) {
    const old = await open(context, { script: NO_OPFS });
    await importDeck(old, 'basic-new.apkg');
    await old.close();
    const page = await open(context);
    await waitText(page, /Norsk/);
    expect(!(await text(page)).includes(APART), 'the moved decks are also offered as a file');
    await page.reload();
    await settled(page);
    await waitText(page, /Norsk/);
  },

  async 'decks in both places stay, and the ones in IndexedDB can be saved to a file'(context) {
    const first = await open(context);
    await importDeck(first, 'subdecks.apkg');
    await first.close();
    const old = await open(context, { script: NO_OPFS });
    await waitText(old, /No decks yet/);
    await importDeck(old, 'basic-new.apkg');
    await old.close();
    const page = await open(context);
    await waitText(page, new RegExp(APART));
    const session = await browser.target().createCDPSession();
    await session.send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId: context.id, downloadPath: downloads });
    await press(page, 'Save them to a file');
    let file;
    for (let i = 0; i < 100 && !file; i++) { await sleep(100); file = fs.readdirSync(downloads).find((f) => f.endsWith('.banki')); }
    expect(file && fs.readFileSync(path.join(downloads, file)).subarray(0, 15).toString() === 'SQLite format 3', 'no backup file came');
    await page.reload();
    await settled(page);
    expect(!(await text(page)).includes(APART), 'still asks after the file is saved');
    const left = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
    expect(left.includes('banki'), 'the old database is gone');
  },

  async 'the policy stops a request to another host'(context) {
    const page = await open(context);
    const loaded = await page.evaluate(async (url) => {
      const load = (tag) => new Promise((resolve) => {
        const el = document.createElement(tag);
        el.onload = el.onloadeddata = () => resolve(`${tag} loaded`);
        el.onerror = () => resolve(null);
        setTimeout(() => resolve(null), 1500);
        el.src = `${url}/${tag}`;
        document.body.append(el);
      });
      await fetch(`${url}/fetch`).catch(() => null);
      const style = document.body.appendChild(document.createElement('div'));
      style.style.cssText = `width:1px;height:1px;background:url(${url}/css)`;
      return (await Promise.all(['img', 'audio', 'video', 'iframe', 'script'].map(load))).filter((r) => r && !r.startsWith('iframe'));
    }, elsewhere);
    expect(hits.length === 0 && loaded.length === 0, `another host got ${hits.join(' ')} ${loaded.join(' ')}`);
  },

  // Also proves that the policy lets banki's own things through: the worker, wasm, fonts, styles and a stored image.
  async 'served and from file://, banki runs under its policy with no error'(context) {
    for (const url of [base, pathToFileURL(path.join(dist, 'index.html')).href]) {
      const page = await open(context, { url });
      expect(await page.$('meta[http-equiv="Content-Security-Policy"]'), 'no policy in the page');
      await importDeck(page, 'media.apkg');
      await page.evaluate(() => document.querySelector('.bk-row-actions button[aria-label^="Study"]').click());
      await waitText(page, /Show answer/);
      await page.evaluate(() => document.fonts.ready);
      await sleep(500);
      const faults = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family));
      expect(faults.length === 0 && page.problems.length === 0, `${url}: ${[...faults, ...page.problems].join(' | ')}`);
      await page.close();
    }
  },
};

let failed = 0;
// Each test has its own browser context, so they run side by side.
await Promise.all(Object.entries(tests).map(async ([name, test]) => {
  const context = await browser.createBrowserContext();
  try {
    await test(context);
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${e.message}`);
  }
  await context.close().catch(() => undefined);
}));
clearTimeout(watchdog);
await stop();
process.exit(failed ? 1 : 0);
