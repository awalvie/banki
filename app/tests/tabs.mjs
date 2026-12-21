// Two real tabs, and what banki keeps and loads in a real browser: `just tabs`. It serves dist on a free port, starts its
// own browser and stops both at the end.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const APP = path.resolve(import.meta.dirname, '..');
const dist = path.join(APP, 'dist');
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
const elsewhere = `http://127.0.0.1:${spy.address().port}`;

const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-tabs-'));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM || execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim(),
  args: ['--no-sandbox'],
});
const stop = async () => {
  await browser.close();
  server.close();
  spy.close();
  fs.rmSync(downloads, { recursive: true, force: true });
};
const watchdog = setTimeout(() => { console.error('tabs: took too long'); void stop().then(() => process.exit(1)); }, 90_000);

// A browser with no OPFS, but in a secure context: the worker removes `getDirectory` before it runs. This is how an older
// banki's second tab, and a browser before it had OPFS, come to keep decks in IndexedDB.
const NO_OPFS = `(() => {
  const Real = window.Worker;
  window.Worker = class extends Real {
    constructor(url, opts) {
      const script = new XMLHttpRequest();
      script.open('GET', url, false);
      script.send();
      super(URL.createObjectURL(new Blob(['Object.defineProperty(navigator.storage, "getDirectory", { value: undefined });\\n', script.responseText], { type: 'text/javascript' })), opts);
    }
  };
})();`;

const LOCKED = 'banki is open in another tab.';
const APART = 'Some of your decks are not in this list.';
const text = (page) => page.evaluate(() => document.body.innerText);
const waitText = (page, re) => page.waitForFunction((source) => new RegExp(source).test(document.body.innerText), { timeout: 15_000 }, re.source)
  .catch(async () => { throw new Error(`no ${re} on the page, which shows: ${(await text(page)).replace(/\s+/g, ' ').slice(0, 200)}`); });
const expect = (ok, what) => { if (!ok) throw new Error(what); };

/** A tab on the decks screen, once it has something to show. */
async function open(context, { url = base, script } = {}) {
  const page = await context.newPage();
  page.problems = [];
  page.on('console', (m) => m.type() === 'error' && page.problems.push(m.text()));
  page.on('pageerror', (e) => page.problems.push(e.message));
  if (script) await page.evaluateOnNewDocument(script);
  await page.goto(url);
  await settled(page);
  return page;
}
const settled = (page) => page.waitForFunction((locked) => document.querySelector('.bk-row, .bk-empty h2') || document.body.innerText.includes(locked), { timeout: 15_000 }, LOCKED);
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
  for (const button of await page.$$('button')) {
    if ((await button.evaluate((b) => b.textContent.trim())) === label) return button.click();
  }
  throw new Error(`no button "${label}"`);
};

const tests = {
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
for (const [name, test] of Object.entries(tests)) {
  const context = await browser.createBrowserContext();
  try {
    await test(context);
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${e.message}`);
  }
  await context.close().catch(() => undefined);
}
clearTimeout(watchdog);
await stop();
process.exit(failed ? 1 : 0);
