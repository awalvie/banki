// Sync and logins in a real browser, against banki's own server: `just sync`. A "computer" and a "phone" (two browser
// contexts) use one login. It runs on localhost (OPFS) and on plain http through a host name (IndexedDB),
// each with a server and a data folder of its own. It builds into a temp folder and stops all that it starts.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { build } from 'vite';

const APP = path.resolve(import.meta.dirname, '..');
const ROOT = path.resolve(APP, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-sync-'));
const dist = path.join(temp, 'dist');
await build({ root: APP, configFile: path.join(APP, 'vite.config.ts'), logLevel: 'silent', build: { outDir: dist } });
const fx = (name) => path.join(APP, 'tests/fixtures/apkg', name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const expect = (ok, what) => { if (!ok) throw new Error(what); };
const step = (text) => console.log(`ok   ${text}`);

const servers = new Set();
const SERVER = [ '--disable-warning=ExperimentalWarning', path.join(ROOT, 'server/main.ts') ];
/** banki's server on a free port, with a data folder of its own. */
async function serve(data) {
  const child = spawn(process.execPath, SERVER, { env: { ...process.env, BANKI_ROOT: dist, BANKI_DATA: data, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  servers.add(child);
  const port = await new Promise((resolve, reject) => {
    child.stdout.on('data', (text) => { const found = /localhost:(\d+)/.exec(text); if (found) resolve(Number(found[1])); });
    child.on('exit', (code) => reject(new Error(`the server ended with ${code}`)));
  });
  return port;
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM || execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim(),
  args: ['--no-sandbox', '--host-resolver-rules=MAP banki.test 127.0.0.1'],
});
const stop = async () => {
  await browser.close();
  for (const child of servers) child.kill();
  fs.rmSync(temp, { recursive: true, force: true });
};
const watchdog = setTimeout(() => { console.error('sync: took too long'); void stop().then(() => process.exit(1)); }, 240_000);

// Keeps the store worker, so the test can read what banki keeps. And it can hold back files that come in:
// `window.__release` lets them go.
const HOOK = `(() => {
  const fetched = window.fetch.bind(window);
  const held = new Promise((done) => { window.__release = done; });
  window.fetch = (url, init) => {
    const file = String(url).startsWith('api/media/') && (init?.method ?? 'GET') === 'GET';
    return file && window.__holdFiles ? held.then(() => fetched(url, init)) : fetched(url, init);
  };
  const Real = window.Worker;
  window.Worker = class extends Real { constructor(url, opts) { super(url, opts); window.__store = this; } };
  let id = 1e9;
  window.__all = (sql) => new Promise((done, fail) => {
    const mine = ++id;
    const hear = (e) => {
      if (e.data.id !== mine) return;
      window.__store.removeEventListener('message', hear);
      e.data.ok ? done(e.data.value) : fail(new Error(e.data.error.message));
    };
    window.__store.addEventListener('message', hear);
    window.__store.postMessage({ id: mine, op: 'all', sql });
  });
})();`;

const all = (page, sql) => page.evaluate((sql) => window.__all(sql), sql);
const text = (page) => page.evaluate(() => document.body.innerText);
const shown = async (page) => (await text(page)).replace(/\s+/g, ' ').slice(0, 300);
const waitText = (page, re) => page.waitForFunction((source) => new RegExp(source).test(document.body.innerText), { timeout: 30_000, polling: 100 }, re.source)
  .catch(async () => { throw new Error(`${page.who}: no ${re} on the page, which shows: ${await shown(page)}`); });

/**
 * Waits until `done` is true, and meanwhile tells the pages that the network is there, so they sync now
 * and not in a minute.
 */
async function until(what, done, pages = []) {
  for (let i = 0; i < 150; i++) {
    if (await done()) return;
    if (i % 5 === 0) for (const page of pages) await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await sleep(200);
  }
  throw new Error(`never: ${what}; ${(await Promise.all(pages.map(async (p) => `${p.who} shows ${await shown(p)}`))).join(' | ')}`);
}
const unsent = async (page) => (await all(page, "SELECT (SELECT COUNT(*) FROM sync_row WHERE dirty) AS n FROM sync_state WHERE enabled"))[0]?.n;
const sent = (page) => until(`${page.who} has sent all`, async () => (await unsent(page)) === 0, [page]);

async function device(who, base, viewport, downloads) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.who = who;
  page.problems = [];
  // Offline and after a session, requests fail, and the browser says so. Nothing else may.
  page.on('console', (m) => m.type() === 'error' && !/\/api\/|ERR_INTERNET_DISCONNECTED/.test(`${m.location().url} ${m.text()}`) && page.problems.push(m.text()));
  page.on('pageerror', (e) => page.problems.push(e?.message ?? String(e)));
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(HOOK);
  const session = await browser.target().createCDPSession();
  await session.send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId: context.id, downloadPath: downloads });
  await page.goto(base);
  await page.waitForSelector('.bk-row, .bk-empty h2', { timeout: 30_000 });
  return page;
}

const press = async (page, label) => {
  await page.waitForFunction((label) => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label && !b.disabled && b.getClientRects().length);
    button?.click();
    return !!button;
  }, { timeout: 15_000, polling: 100 }, label).catch(async () => { throw new Error(`${page.who}: no button "${label}"; the page shows: ${await shown(page)}`); });
  await sleep(300);
};
const to = async (page, hash) => {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await sleep(300);
};
const closed = (page) => page.waitForSelector('[role=dialog], [role=alertdialog]', { hidden: true, timeout: 30_000 })
  .catch(async () => { throw new Error(`${page.who}: the sheet did not close: ${await shown(page)}`); });
const account = async (page) => {
  await page.click('.bk-nav-account');
  await page.waitForSelector('[role=dialog], [role=alertdialog]');
  await sleep(600);
};
const escape = async (page) => {
  await page.keyboard.press('Escape');
  await closed(page);
};

/** In the sheet of the account: fills in and sends the form. */
async function signIn(page, name, password, { create = false } = {}) {
  if (create) await page.evaluate(() => [...document.querySelectorAll('.bk-switch-item')].find((e) => e.textContent === 'New login').click());
  const field = await page.waitForSelector('[role=dialog] input[name=username]');
  if (!(await field.evaluate((e) => e.readOnly))) await field.type(name);
  await page.type('[role=dialog] input[name=password]', password);
  await page.keyboard.press('Enter');
}

async function importDeck(page, name) {
  await to(page, '#/import');
  await (await page.waitForSelector('input[type=file]')).uploadFile(fx(name));
  await waitText(page, /is in\.|are in\./);
  await to(page, '#/decks');
}

/** The rows of the Decks screen, as text. */
const decks = async (page) => {
  await to(page, '#/decks');
  return page.$$eval('.bk-row-text', (rows) => rows.map((r) => r.textContent).join(' / '));
};
const study = async (page, deck) => {
  await to(page, '#/decks');
  await page.waitForSelector(`[aria-label="Study ${deck}"]`);
  await page.click(`[aria-label="Study ${deck}"]`);
  await waitText(page, /Show answer/);
};
const rate = async (page, key) => {
  await page.keyboard.press(' ');
  await page.waitForSelector('.rate-btn');
  await page.keyboard.press(key);
  await sleep(500);
};

/** Each answer here: the front of its card and the rating. */
const answers = async (page) => (await all(page, "SELECT json_extract(note.fields, '$[0]') AS front, review.rating FROM review JOIN card ON card.id = review.card_id JOIN note ON note.id = card.note_id WHERE review.before IS NOT NULL ORDER BY front, review.rating")).map((r) => `${r.front}:${r.rating}`).join(' ');
const cards = async (page) => (await all(page, "SELECT json_extract(note.fields, '$[0]') AS front, json_extract(note.fields, '$[1]') AS back FROM card JOIN note ON note.id = card.note_id JOIN live_deck ON live_deck.id = card.deck_id ORDER BY front")).map((r) => `${r.front}=${r.back}`).join(' | ');

const openCard = async (page, deck, front) => {
  await to(page, '#/decks');
  await page.evaluate((deck) => [...document.querySelectorAll('.bk-row-name')].find((a) => a.textContent.trim() === deck).click(), deck);
  await page.waitForFunction((front) => [...document.querySelectorAll('.bk-tr, .bk-cardrow')].some((r) => r.textContent.includes(front)), { timeout: 15_000 }, front);
  await page.evaluate((front) => [...document.querySelectorAll('.bk-tr, .bk-cardrow')].find((r) => r.textContent.includes(front)).scrollIntoView({ block: 'center' }), front);
  await sleep(200);
  for (const row of await page.$$('.bk-tr, .bk-cardrow')) {
    if (!(await row.evaluate((e, front) => e.textContent.includes(front), front))) continue;
    await row.click();
    break;
  }
  await page.waitForSelector('[role=dialog] textarea');
  await sleep(600);
};
const retype = async (page, n, value) => {
  const area = (await page.$$('[role=dialog] textarea'))[n];
  await area.click();
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type(value);
};

const offline = async (on, ...pages) => { for (const page of pages) await page.setOfflineMode(on); };

async function run(mode, host) {
  const data = path.join(temp, `data-${mode}`);
  const port = await serve(data);
  const base = `http://${host}:${port}/`;
  const downloads = path.join(temp, `downloads-${mode}`);
  fs.mkdirSync(downloads);
  const computer = await device('computer', base, { width: 1440, height: 900 }, downloads);
  const phone = await device('phone', base, { width: 390, height: 844, isMobile: true, hasTouch: true }, downloads);
  const secure = await computer.evaluate(() => isSecureContext);
  expect(secure === (mode === 'OPFS'), `${mode}: a secure context is ${secure}`);
  const PASSWORD = 'solskinn-1';

  await importDeck(computer, 'media.apkg');
  await importDeck(computer, 'subdecks.apkg');
  await account(computer);
  await signIn(computer, 'kari', PASSWORD, { create: true });
  await closed(computer);
  await sent(computer);
  await until('the files are on the server', async () => (await all(computer, 'SELECT (SELECT COUNT(*) FROM media) - (SELECT COUNT(*) FROM sync_media) AS n'))[0].n === 0);
  await until('a backup file', async () => fs.readdirSync(downloads).some((f) => f.endsWith('.banki')));
  step(`${mode}: decks with a picture, a new login, and the backup file first`);

  await phone.evaluate(() => { window.__holdFiles = true; });
  await press(phone, 'Sign in');
  await signIn(phone, 'kari', PASSWORD);
  await closed(phone);
  await phone.waitForSelector('.bk-row', { timeout: 30_000 });
  // The cards are here and the picture is not. It shows on the same page when it comes.
  const [{ id }] = await all(phone, "SELECT id FROM deck WHERE name = 'Norsk ord'");
  await to(phone, `#/print/${id}`);
  await phone.waitForFunction(() => document.querySelector('table, .bk-face, .bk-print') !== null, { timeout: 15_000 });
  const pictures = () => phone.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth > 0 && !i.closest('nav')).length);
  await sleep(1000);
  const without = await pictures();
  await phone.evaluate(() => { window.__holdFiles = false; window.__samePage = true; window.__release(); });
  await until('the picture shows without a reload', async () => (await pictures()) > without);
  expect(await phone.evaluate(() => window.__samePage), 'the page was loaded again');
  await to(phone, '#/decks');
  await until('the phone has the files', async () => (await all(phone, 'SELECT COUNT(*) AS n FROM media'))[0].n > 0);
  const first = await decks(computer);
  await until('the same decks', async () => (await decks(phone)) === first, [phone]);
  expect((await cards(phone)) === (await cards(computer)), `other cards: ${await cards(phone)}`);
  await study(phone, 'Norsk ord');
  await phone.waitForFunction(() => [...document.querySelectorAll('.bk-face img')].some((i) => i.complete && i.naturalWidth > 0), { timeout: 15_000 })
    .catch(() => { throw new Error('no picture on the phone'); });
  await to(phone, '#/decks');
  step(`${mode}: an empty phone signs in and gets the decks and the picture`);

  await offline(true, computer, phone);
  await study(computer, 'Norsk ord');
  await rate(computer, '3');
  await to(computer, '#/decks');
  await study(computer, 'Verb');
  await rate(computer, '4');
  await to(computer, '#/decks');
  await sleep(1100);
  await study(phone, 'Norsk ord');
  await rate(phone, '1');
  await to(phone, '#/decks');
  await study(phone, 'Substantiv');
  await rate(phone, '4');
  await to(phone, '#/decks');
  await waitText(computer, /Decks/);
  expect((await unsent(computer)) > 0 && (await unsent(phone)) > 0, 'nothing waits to be sent');
  await offline(false, computer, phone);
  await sent(computer);
  await until('the phone has sent and has all four answers', async () => (await unsent(phone)) === 0 && (await answers(phone)).split(' ').length >= 4, [phone]);
  await until('the computer has all answers', async () => (await answers(computer)) === (await answers(phone)), [computer]);
  const both = await answers(computer);
  expect(/:1( |$)/.test(both) && /:3( |$)/.test(both), `the two answers on one card: ${both}`);
  await until('the same counts', async () => (await decks(computer)) === (await decks(phone)), [computer, phone]);
  const schedules = "SELECT note.guid, card.ord, state, due, reps, lapses FROM card JOIN note ON note.id = card.note_id ORDER BY note.guid, card.ord";
  expect(JSON.stringify(await all(computer, schedules)) === JSON.stringify(await all(phone, schedules)), 'the schedules differ');
  step(`${mode}: rated offline on both, the same card too: one set of counts, both answers on both`);

  // A list that is on screen shows what came in, with no reload.
  await to(phone, '#/decks');
  await phone.evaluate(() => [...document.querySelectorAll('.bk-row-name')].find((a) => a.textContent.trim() === 'Verb').click());
  await phone.waitForSelector('.bk-cardrow');
  const front = await computer.evaluate(() => window.__all("SELECT json_extract(note.fields, '$[0]') AS front FROM card JOIN note ON note.id = card.note_id JOIN deck ON deck.id = card.deck_id WHERE deck.name = 'Verb' ORDER BY card.id")).then((r) => r.map((x) => x.front));
  await openCard(computer, 'Verb', front[0]);
  await retype(computer, 1, 'changed on the computer');
  await press(computer, 'Save');
  await closed(computer);
  await sent(computer);
  await until('the open deck page shows the new text', async () => (await text(phone)).includes('changed on the computer'), [phone]);
  step(`${mode}: an edit shows on the open deck page of the other device`);

  // An editor with text that is not saved keeps it, also when the card goes on the other device.
  await openCard(computer, 'Verb', front[1]);
  await retype(computer, 1, 'not saved yet');
  await openCard(phone, 'Verb', front[1]);
  await press(phone, 'Delete card');
  await sent(phone);
  await computer.evaluate(() => window.dispatchEvent(new Event('online')));
  await sleep(1500);
  expect((await computer.$eval('[role=dialog] textarea:nth-of-type(1)', () => true)) && (await computer.$$eval('[role=dialog] textarea', (a) => a[1].value)) === 'not saved yet', 'the editor lost its text');
  await press(computer, 'Cancel');
  await press(computer, 'Discard');
  await until('the deleted card goes on the computer', async () => !(await cards(computer)).includes(front[1]), [computer]);
  step(`${mode}: an open editor keeps its text, and the delete comes when it closes`);

  // Edit on one, delete on the other, both offline: the newest wins.
  await offline(true, computer, phone);
  await openCard(computer, 'Verb', front[2]);
  await retype(computer, 1, 'edited first');
  await press(computer, 'Save');
  await closed(computer);
  await sleep(1100);
  await openCard(phone, 'Verb', front[2]);
  await press(phone, 'Delete card');
  await offline(false, computer);
  await sent(computer);
  await offline(false, phone);
  await sent(phone);
  await until('the card is gone on both', async () => !(await cards(computer)).includes(front[2]) && (await cards(computer)) === (await cards(phone)), [computer, phone]);
  step(`${mode}: edit on one, delete on the other: the later delete wins`);

  // Undo of a rating goes on both.
  const before = await answers(computer);
  await study(computer, 'Substantiv');
  await rate(computer, '2');
  await sent(computer);
  await until('the rating is on the phone', async () => (await answers(phone)) !== before, [phone]);
  await computer.keyboard.press('z');
  await sent(computer);
  await to(computer, '#/decks');
  await until('the undo is on the phone', async () => (await answers(phone)) === before && (await answers(computer)) === before, [phone]);
  step(`${mode}: an undone rating goes on both`);

  const kept = [await decks(computer), await cards(computer), await answers(computer)];
  for (const page of [computer, phone]) {
    await to(page, '#/decks');
    await page.reload();
    await page.waitForSelector('.bk-row', { timeout: 30_000 });
    await page.waitForFunction(() => /^kari,/.test(document.querySelector('.bk-nav-account')?.getAttribute('aria-label') ?? ''), { timeout: 15_000 });
  }
  await until('the same after a reload', async () => JSON.stringify([await decks(phone), await cards(phone), await answers(phone)]) === JSON.stringify(kept), [phone]);
  expect((await computer.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat().filter((u) => u.includes('/api/'))).catch(() => [])).length === 0, 'the service worker kept an api answer');
  step(`${mode}: a reload keeps the login and the data`);

  // The session ends on the server: the person who runs it sets a new password.
  const NEXT = 'solskinn-2';
  execFileSync(process.execPath, [...SERVER, 'password', 'kari'], { env: { ...process.env, BANKI_DATA: data }, input: `${NEXT}\n`, stdio: ['pipe', 'ignore', 'inherit'] });
  await until('the computer asks to sign in again', async () => computer.$eval('.bk-nav-account', (e) => e.getAttribute('aria-label') === 'Sign in again'), [computer]);
  await study(computer, 'Substantiv');
  await rate(computer, '3');
  await to(computer, '#/decks');
  await account(computer);
  expect(await computer.$eval('[role=dialog] input[name=username]', (e) => e.value === 'kari' && e.readOnly), 'the name is not set');
  await signIn(computer, 'kari', NEXT);
  await closed(computer);
  await sent(computer);
  step(`${mode}: a session that ended: the decks work, and a sign in sends what waited`);

  await until('the phone asks too', async () => phone.$eval('.bk-nav-account', (e) => e.getAttribute('aria-label') === 'Sign in again'), [phone]);
  await account(phone);
  await signIn(phone, 'kari', NEXT);
  await closed(phone);
  await sent(phone);

  await offline(true, phone);
  await to(phone, '#/decks');
  await press(phone, 'New deck');
  await phone.keyboard.type('Bare her');
  await phone.keyboard.press('Enter');
  await phone.waitForSelector('[role=dialog] textarea');
  await escape(phone);
  await to(phone, '#/decks');
  await account(phone);
  await press(phone, 'Sign out');
  await waitText(phone, /not sent\./);
  await press(phone, 'Cancel');
  await escape(phone);
  expect((await decks(phone)).includes('Bare her'), 'Cancel removed the decks');
  await account(phone);
  await press(phone, 'Sign out');
  await press(phone, 'Sign out anyway');
  await waitText(phone, /No decks yet/);
  const [left] = await all(phone, 'SELECT (SELECT COUNT(*) FROM note) + (SELECT COUNT(*) FROM deck) + (SELECT COUNT(*) FROM media) + (SELECT COUNT(*) FROM review) + (SELECT COUNT(*) FROM sync_row) AS n');
  expect(left.n === 0, `${left.n} rows are still on the phone`);
  await offline(false, phone);
  await phone.reload();
  await waitText(phone, /No decks yet/);
  await sleep(1500);
  expect(!(await phone.$('.bk-row')), 'a reload signed in again');
  expect(await phone.$eval('.bk-nav-account', (e) => e.getAttribute('aria-label') === 'Sign in'), 'the phone does not offer a sign in');
  step(`${mode}: sign out with changes that cannot be sent: asks, removes all, and stays out after a reload`);

  await press(phone, 'Sign in');
  await signIn(phone, 'ola', PASSWORD, { create: true });
  await closed(phone);
  await until('the second login is synced', async () => phone.$eval('.bk-nav-account', (e) => /Synced/.test(e.getAttribute('aria-label'))), [phone]);
  await waitText(phone, /No decks yet/);
  const [none] = await all(phone, 'SELECT (SELECT COUNT(*) FROM note) + (SELECT COUNT(*) FROM deck) + (SELECT COUNT(*) FROM media) AS n');
  expect(none.n === 0, `the second login sees ${none.n} rows`);
  expect((await decks(computer)).length > 0, 'the computer lost its decks');
  step(`${mode}: a second login sees none of it`);

  for (const page of [computer, phone]) {
    expect(page.problems.length === 0, `${page.who}: ${page.problems.join(' | ')}`);
    await page.browserContext().close();
  }
}

let failed = 0;
// Both at once: they share only the browser.
await Promise.all([['OPFS', 'localhost'], ['IndexedDB', 'banki.test']].map(async ([mode, host]) => {
  try {
    await run(mode, host);
  } catch (e) {
    failed++;
    console.log(`FAIL ${mode}\n     ${e.message}`);
  }
}));
clearTimeout(watchdog);
await stop();
process.exit(failed ? 1 : 0);
