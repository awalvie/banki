// The walk for uicheck (`just audit`, `just shots`): drives the app through every screen.
// uicheck calls the default export once per viewport, colour scheme and mode, in a fresh browser.
// It calls `state(name)` at each screen; the audit checks the page then, the shots tool shoots it.
// Decks come from app/tests/fixtures/apkg only, so CI has everything it needs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FIXTURES = path.resolve(import.meta.dirname, 'fixtures/apkg');
const fx = (name) => path.join(FIXTURES, name);
// Not an Anki deck, and not a list.
const PICTURE = path.resolve(import.meta.dirname, '../public/icon-192.png');
const WORDS_CSV = path.resolve(import.meta.dirname, 'fixtures/list/Norsk words.csv');
// A second of silence: the editor stores it as it is.
const SOUND_FILE = path.join(os.tmpdir(), 'huske.wav');
fs.writeFileSync(SOUND_FILE, Buffer.concat([Buffer.from('UklGRmQfAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAfAAA=', 'base64'), Buffer.alloc(8000)]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The owner opens banki on a plain-http host name (a tailnet name, say). There the browser has
// no OPFS: banki uses IndexedDB, or memory when that fails too. `banki.test` is mapped to 127.0.0.1
// by --host-resolver-rules in uicheck.json, which makes the page a non-secure context.
// SQLite runs in a worker, and the worker picks the store. A page script cannot reach it, so wrap
// `Worker`: each new worker first removes `indexedDB`, then runs the real script.
// The script is copied in, not imported: the page's security policy lets a worker load no other script.
const workerWithout = (line) => `(() => {
  const Real = window.Worker;
  window.Worker = class extends Real {
    constructor(url, opts) {
      const script = new XMLHttpRequest();
      script.open('GET', url, false);
      script.send();
      super(URL.createObjectURL(new Blob([${JSON.stringify(line + '\n')}, script.responseText], { type: 'text/javascript' })), opts);
    }
  };
})();`;
const NO_IDB = workerWithout('Object.defineProperty(self, "indexedDB", { value: undefined });');
// A secure page whose browser has no OPFS, so banki keeps its decks in IndexedDB.
const NO_OPFS = workerWithout('Object.defineProperty(navigator.storage, "getDirectory", { value: undefined });');

export const modes = [
  { name: 'default' },
  { name: 'http-idb', host: 'banki.test' },
  { name: 'http-memory', host: 'banki.test', initScript: NO_IDB },
];

// The first visible, uncovered control whose text is `text` (or starts with it).
const CONTROLS = 'a, button, [role=button], [role=tab]';
async function byText(page, text, sel = CONTROLS) {
  for (const el of await page.$$(sel)) {
    const t = await el.evaluate((e) => (e.textContent || '').replace(/\s+/g, ' ').trim());
    if (!(t === text || t.startsWith(text))) continue;
    const hit = await el.evaluate((e) => {
      const b = e.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) return false;
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return !!top && (e.contains(top) || top.contains(e));
    });
    if (hit) return el;
  }
  return null;
}

// As a person does: a control that is not in view is scrolled to. It must then lie free, or the click fails.
const scrollTo = (page, text, sel = CONTROLS) => page.evaluate((text, sel) => {
  [...document.querySelectorAll(sel)].find((e) => (e.textContent || '').replace(/\s+/g, ' ').trim().startsWith(text) && e.getClientRects().length)?.scrollIntoView({ block: 'center' });
}, text, sel);

async function click(page, text, sel) {
  let el = null;
  for (let i = 0; i < 20 && !el; i++) {
    el = await byText(page, text, sel);
    if (!el && i === 8) await scrollTo(page, text, sel);
    if (!el) await sleep(100);
  }
  if (!el) throw new Error(`no "${text}" to click`);
  await el.click();
  await sleep(600);
}

/** The check before an import: the cards, then the main button. */
async function confirmImport(page, state, name) {
  await page.waitForSelector('.bk-check-actions', { timeout: 60000 });
  await sleep(300);
  if (state) await state(name);
  await page.click('.bk-check-actions .btn:last-child');
}

// Imports a file. A deck that is already here asks first: `onAsk` is the button to press (and `ask` names the state).
async function importFile(page, file, { onAsk = 'Keep both', ask, state } = {}) {
  await click(page, 'Import', 'nav a, nav button, [role=tab], a, button');
  const input = await page.waitForSelector('input[type=file]');
  await input.uploadFile(file);
  const waitText = (re) => page.waitForFunction((src) => new RegExp(src).test(document.body.innerText), { timeout: 60000 }, re.source);
  await waitText(/is in\.|are in\.|updated\.|Imported|Updated|already here/);
  if (/already here/.test(await page.evaluate(() => document.body.innerText))) {
    if (ask && state) await state(ask);
    await click(page, onAsk);
    // An update shows its cards first.
    if (onAsk === 'Update it') await confirmImport(page, state, 'import check of an update');
    await waitText(/is in\.|are in\.|updated\.|Imported|Updated/);
  }
}

async function pressDown(page, key) { await page.keyboard.press(key); await sleep(500); }

const toHash = async (page, hash) => {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await sleep(500);
};

// About is a button of the Settings page. Ends on Decks.
async function aboutState(page, state, name) {
  await toHash(page, '#/settings');
  await click(page, 'About banki');
  await state(name);
  await pressDown(page, 'Escape');
  await toHash(page, '#/decks');
}

// A banki server that a test can cut off, or make refuse one request, with nothing in the console. The app takes
// `fetch` when it starts, so this goes in before it.
const API_SWITCHES = `(() => {
  const real = window.fetch.bind(window);
  window.fetch = (url, options) => {
    if (String(url).startsWith('api/')) {
      if (window.__offline) return Promise.reject(new TypeError('offline'));
      const refused = window.__refuse;
      if (refused && options?.method === 'POST') {
        window.__refuse = null;
        return Promise.resolve(new Response(JSON.stringify({ error: refused[1] }), { status: refused[0] }));
      }
    }
    return real(url, options);
  };
})();`;

// Sync and logins: each sheet and state of the account. `just audit` runs a server with a data folder (ui.mjs).
// It ends signed out, with no decks, as it started.
async function walkSync({ page, base, state }) {
  const switches = await page.evaluateOnNewDocument(API_SWITCHES);
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
  // A server with no data folder has no sync: nothing to walk.
  if (!(await page.$('.bk-nav-account'))) throw new Error('no way to sync: the server has no BANKI_DATA');
  const account = async () => {
    await page.click('.bk-nav-account');
    await sleep(700);
  };
  const type = async (selector, value) => {
    await page.click(selector, { count: 3 });
    await page.keyboard.press('Backspace');
    await page.type(selector, value);
  };
  const closed = () => page.waitForSelector('[role=dialog], [role=alertdialog]', { hidden: true, timeout: 15000 });
  const synced = () => page.waitForFunction(() => /Synced/.test(document.querySelector('.bk-nav-account')?.getAttribute('aria-label') ?? ''), { timeout: 30000 });
  const name = `Kari ${Math.floor(Math.random() * 1e6)}`;

  await account();
  await state('sign in');
  await click(page, 'New login', '.bk-switch-item');
  await type('[name=username]', name);
  await type('[name=password]', 'solskinn-1');
  await state('new login');
  await page.evaluate(() => { window.__refuse = [409, 'taken']; });
  await page.keyboard.press('Enter');
  await says(page, 'That name is taken.');
  await state('new login refused');
  await page.click('[aria-label="Show password"]');
  await state('password shown');
  await page.keyboard.press('Tab');
  await page.click('[type=submit]');
  await closed();
  await synced();
  await state('decks signed in with no decks');

  const newDeck = async (title) => {
    await click(page, 'New deck');
    await page.keyboard.type(title);
    await pressDown(page, 'Enter');
    await sleep(800);
    await pressDown(page, 'Escape');
    await toHash(page, '#/decks');
  };
  await importFile(page, fx('subdecks.apkg'));
  await click(page, 'Back to decks');
  // Enough rows to fill the page: uicheck does not see the rows (display: contents) and calls a short list a floating block.
  for (const title of ['Byen', 'Mat', 'Skogen']) await newDeck(title);
  await synced();
  await state('decks signed in');
  await account();
  await state('sync sheet');
  await click(page, 'Password', '[role=dialog] button');
  await state('change password');
  await click(page, 'Cancel', '[role=dialog] button');
  await click(page, 'Delete', '[role=dialog] button');
  await state('delete login');
  await click(page, 'Cancel', '[role=dialog] button');
  await pressDown(page, 'Escape');
  await closed();

  // No connection, with a new deck that waits.
  await page.evaluate(() => { window.__offline = true; });
  await newDeck('Huset');
  await page.waitForFunction(() => /No connection/.test(document.querySelector('.bk-nav-account').getAttribute('aria-label')), { timeout: 15000 });
  await state('decks with no connection');
  await account();
  await state('sync sheet with no connection');
  await click(page, 'Sign out', '[role=dialog] button');
  await says(page, 'not sent.');
  await state('sign out question');
  await click(page, 'Cancel', '[role=alertdialog] button');
  await pressDown(page, 'Escape');
  await closed();
  await page.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); });
  await synced();
  await toHash(page, '#/settings');
  await state('settings signed in');
  await toHash(page, '#/decks');

  // The session ends on the server.
  await page.evaluate(() => fetch('api/logout', { method: 'POST', headers: { 'X-Banki': '1' } }));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() => document.querySelector('.bk-nav-account').getAttribute('aria-label') === 'Sign in again', { timeout: 15000 });
  await state('decks with the session ended');
  await account();
  await state('sign in again');
  await page.evaluate(() => { window.__refuse = [401, 'wrong']; });
  await type('[name=password]', 'solskinn-2');
  await page.keyboard.press('Enter');
  await says(page, 'Wrong name or password.');
  await state('sign in refused');
  await type('[name=password]', 'solskinn-1');
  await page.keyboard.press('Enter');
  await closed();
  await synced();
  await account();
  await click(page, 'Sign out', '[role=dialog] button');
  await closed();
  await says(page, 'No decks yet.');
  await page.removeScriptToEvaluateOnNewDocument(switches.identifier);
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
}

// The Settings page, its list of hours and About. Leaves every choice as it was, and ends on Decks.
async function walkSettings({ page, state }) {
  await toHash(page, '#/settings');
  await page.waitForSelector('.bk-set-hour');
  await state('settings');
  await (await page.$('.bk-set-hour .bk-select')).click();
  await page.waitForSelector('[role=listbox]');
  await sleep(300);
  await state('settings day starts at');
  await pressDown(page, 'Escape');
  // On a phone a control can lie under the tab bar.
  const press = async (text, sel) => {
    await page.$$eval(sel, (all, t) => all.find((e) => e.textContent.trim() === t).scrollIntoView({ block: 'center' }), text);
    await click(page, text, sel);
  };
  await press('85%', '.bk-chip');
  await press('Play sound automatically', '.switch');
  await state('settings changed');
  await press('90%', '.bk-chip');
  await press('Play sound automatically', '.switch');
  await aboutState(page, state, 'about');
}

// The browser offers an install, a new version is ready, and the iPhone hint. A test browser
// does none of these by itself, so fake what the app listens to.
async function installStates(page, base, state) {
  const about = (name) => aboutState(page, state, name);
  const offer = () => page.evaluate(() => window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt: async () => {} })));

  await offer();
  await about('about with install');
  await page.keyboard.down('Control');
  await page.keyboard.press('k');
  await page.keyboard.up('Control');
  await sleep(500);
  await page.keyboard.type('install');
  await sleep(400);
  await state('command menu install');
  await pressDown(page, 'Escape');
  // Deck names with their parents: one line each. Wait for the menu to be gone: Ctrl+K does nothing over it.
  await page.waitForSelector('[role=dialog]', { hidden: true });
  await page.keyboard.down('Control');
  await page.keyboard.press('k');
  await page.keyboard.up('Control');
  await sleep(500);
  await page.waitForSelector('[cmdk-input]');
  await page.keyboard.type('norsk');
  await sleep(400);
  await state('command menu decks');
  await pressDown(page, 'Escape');

  const userAgent = await page.browser().userAgent();
  await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
  // A service worker with a new version waiting.
  const fake = await page.evaluateOnNewDocument(() => {
    const registration = { waiting: { postMessage() {} }, installing: null, active: null, addEventListener() {}, update: async () => {} };
    const worker = { controller: {}, ready: Promise.resolve(registration), register: async () => registration, addEventListener() {} };
    Object.defineProperty(Navigator.prototype, 'serviceWorker', { get: () => worker, configurable: true });
  });
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(800);
  await state('new version toast');
  await about('about on iphone');
  await page.removeScriptToEvaluateOnNewDocument(fake.identifier);
  await page.setUserAgent(userAgent);
}

// Opens the card row whose front starts with `front`, and waits for the editor.
async function openRow(page, front) {
  for (const row of await page.$$('.bk-tr, .bk-cardrow')) {
    if (!(await row.evaluate((e, t) => e.textContent.trim().startsWith(t), front))) continue;
    // Far down a list, a phone's tab bar lies over the row.
    await row.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await sleep(300);
    await row.click();
    await page.waitForSelector('[role=dialog]', { timeout: 5000 });
    await sleep(800);
    return;
  }
  throw new Error(`no card row "${front}" to open`);
}

// Types in the nth text area of the editor, in place of what it holds.
async function retype(page, n, text) {
  const area = (await page.$$('[role=dialog] textarea'))[n];
  await area.click();
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  for (const [i, line] of text.split('\n').entries()) {
    if (i) await page.keyboard.press('Enter');
    await page.keyboard.type(line);
  }
  await sleep(300);
}

// The editor on a card with images, and on long text of your own.
async function walkEditor({ page, base, state }) {
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
  await importFile(page, fx('media.apkg'));
  await click(page, 'Back to decks');
  // The newest "Norsk ord" holds the file's cards.
  await page.evaluate(() => [...document.querySelectorAll('.bk-row-name')].filter((a) => a.textContent.trim().startsWith('Norsk ord')).at(-1).click());
  await sleep(800);
  await openRow(page, 'hus');
  await state('card editor formatted');
  await pressDown(page, 'Escape');
  // Not "huske": its back has a sound, so a back with no text is not empty.
  await openRow(page, 'bok');
  await retype(page, 1, '');
  await page.keyboard.down('Control');
  await pressDown(page, 'Enter');
  await page.keyboard.up('Control');
  await state('card editor empty back');
  await click(page, 'Cancel');
  await state('card editor discard');
  await click(page, 'Discard');
  await click(page, 'Add card');
  await retype(page, 0, 'What do you call the long, light evenings in the north of Norway, when the sun stays up past midnight and nobody in the town wants to go to bed yet?');
  await retype(page, 1, 'midnattssol\nthe midnight sun\nList<String> & "quotes"');
  await state('card editor long');
  // A card longer than a phone screen: a scroll must bring Cancel where a tap lands on it. `click` needs that.
  await retype(page, 1, 'What do you call the long, light evenings in the north of Norway, when the sun stays up past midnight and nobody in the town wants to go to bed yet?');
  await page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent === 'Cancel').scrollIntoView({ block: 'end' }));
  await sleep(600);
  await click(page, 'Cancel');
  await click(page, 'Discard');
}

// Picture files go to the field's own file input, as the small button's chooser would give them.
const choose = async (page, side, file) => {
  await (await page.$(`[role=dialog] [data-side=${side}] input[type=file]`)).uploadFile(file);
  await sleep(800);
};

// A two-way card and pictures in the editor, in a deck of their own.
async function walkPictures({ page, base, state }) {
  await page.goto(`${base}#/decks`, { waitUntil: 'networkidle0' });
  await sleep(600);
  // The row sits under a long list: on a phone it is out of the window.
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /new deck/i.test(b.textContent)).scrollIntoView({ block: 'center' }));
  await sleep(300);
  await click(page, 'New deck');
  await page.keyboard.type('Huset');
  await pressDown(page, 'Enter');
  await sleep(800);
  await state('new deck card editor');
  await pressDown(page, 'Escape');
  await click(page, 'Add card');
  await retype(page, 0, 'huske');
  await retype(page, 1, 'to remember');
  await click(page, 'Also ask back to front', 'label');
  await state('add card two-way');
  await choose(page, 'front', PICTURE);
  await state('add card picture in front');
  await retype(page, 0, '');
  await retype(page, 1, 'house');
  await state('add card picture only side');
  await choose(page, 'back', WORDS_CSV);
  await says(page, "banki can't use that file as a picture.");
  await state('add card refused file');
  await ctrlEnter(page);
  await toastsGone(page);
  await state('deck with picture cards');
  await openRow(page, 'Picture');
  await state('card editor with picture');
  await (await page.$('[aria-label="Add a sound to the front"]')).click();
  await sleep(600);
  await state('card editor sound box');
  await (await page.$('[role=dialog] [data-side=front] .bk-rec input[type=file]')).uploadFile(SOUND_FILE);
  await sleep(800);
  await state('card editor with sound');
  // Not Ctrl+Enter: with touch the focus is on the sound button, which takes it.
  await click(page, 'Save');
  await toastsGone(page);
  await click(page, 'Study');
  await sleep(600);
  await state('picture card front');
  await click(page, 'Show answer');
  await state('picture card back');
  // Cards of a deck file: a wide picture on each side, and a side that stays as source.
  await deckByName(page, base, 'Hard cards');
  await openRow(page, 'Which organ');
  await state('card editor wide pictures');
  await pressDown(page, 'Escape');
  await openRow(page, 'What is each layer');
  await state('card editor source view');
  await pressDown(page, 'Escape');
  await page.goto(base, { waitUntil: 'networkidle0' });
}

// A fill-the-blank card: hide words in Add card, then take a blank away. The second is left out of the save.
async function walkCloze({ page, base, state }) {
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
  await openDeck(page, 'Kart');
  await click(page, 'Add card');
  await retype(page, 0, 'Oslo is the capital of Norway.');
  await click(page, 'Hide this', '[role=dialog] button');
  await state('cloze add nothing selected');
  await selectWords(page, 'Oslo');
  await click(page, 'Hide this', '[role=dialog] button');
  await selectWords(page, 'Norway');
  await click(page, 'Hide this', '[role=dialog] button');
  await page.type('[aria-label="Hint for blank 2"]', 'country');
  await state('cloze add');
  await ctrlEnter(page);
  await toastsGone(page);
  await openRow(page, '•••');
  await (await page.$('[aria-label^="Remove blank 2"]')).click();
  await sleep(300);
  await state('cloze editor blank removed');
  await page.goto(base, { waitUntil: 'networkidle0' });
}

// Selects words in the first field of the editor, as a drag over them does.
async function selectWords(page, words) {
  await page.$eval('[role=dialog] textarea', (area, w) => {
    area.focus();
    area.setSelectionRange(area.value.indexOf(w), area.value.indexOf(w) + w.length);
  }, words);
  await sleep(200);
}

// Draws a box on the picture editor, from and to parts of the picture.
async function drawBox(page, [x0, y0], [x1, y1]) {
  const svg = await page.$('.bk-occ-stage svg');
  await svg.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await sleep(300);
  const b = await svg.boundingBox();
  await page.mouse.move(b.x + b.width * x0, b.y + b.height * y0);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * x1, b.y + b.height * y1, { steps: 4 });
  await page.mouse.up();
  await sleep(200);
}

// Picture cards: make them, review them, edit their boxes, and an imported one.
async function walkOcclusion({ page, base, state }) {
  await page.goto(`${base}#/decks`, { waitUntil: 'networkidle0' });
  await sleep(600);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /new deck/i.test(b.textContent)).scrollIntoView({ block: 'center' }));
  await sleep(300);
  await click(page, 'New deck');
  await page.keyboard.type('Kart');
  await pressDown(page, 'Enter');
  await sleep(800);
  await pressDown(page, 'Escape');
  await click(page, 'Add card');
  await click(page, 'Hide parts of a picture', '[role=dialog] button');
  await state('picture editor empty');
  await (await page.$('[role=dialog] input[type=file]')).uploadFile(PICTURE);
  await page.waitForSelector('.bk-occ-stage svg');
  await sleep(600);
  await ctrlEnter(page);
  await state('picture editor no box');
  await drawBox(page, [0.1, 0.15], [0.45, 0.4]);
  await drawBox(page, [0.55, 0.6], [0.9, 0.85]);
  await state('picture editor boxes');
  await ctrlEnter(page);
  await toastsGone(page);
  await state('deck with picture boxes');
  await click(page, 'Study');
  await sleep(800);
  await state('occlusion card front');
  await click(page, 'Show answer');
  await state('occlusion card back');
  await page.goto(`${base}#/decks`, { waitUntil: 'networkidle0' });
  await sleep(600);
  await deckByName(page, base, 'Kart');
  await openRow(page, 'Picture');
  await page.waitForSelector('.bk-occ-stage svg');
  await sleep(600);
  await state('picture card editor');
  await page.evaluate(() => document.querySelector('[data-box]').focus());
  await pressDown(page, 'ArrowRight');
  await pressDown(page, 'Delete');
  await ctrlEnter(page);
  await says(page, 'Box removed, with its card');
  await toastsGone(page);
  await state('picture box removed');
  await importFile(page, fx('image-occlusion.apkg'));
  await state('import result picture cards');
  await click(page, 'Study now');
  await sleep(800);
  await state('imported occlusion front');
  await click(page, 'Show answer');
  await state('imported occlusion back');
  await page.goto(base, { waitUntil: 'networkidle0' });
}

// A toast covers part of the page for a few seconds. Waits until it has gone.
const toastsGone = (page) => page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), { timeout: 15000 });

// A deck with note types of its own: cards banki cannot show in the result, and an editor with one side fixed.
async function walkTemplates({ page, base, state }) {
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
  await importFile(page, fx('templates.apkg'));
  await state('import result cannot show');
  await click(page, 'Back to decks');
  await page.evaluate(() => [...document.querySelectorAll('.bk-row-name')].filter((a) => a.textContent.trim().startsWith('Norsk ord')).at(-1).click());
  await sleep(800);
  await openRow(page, 'katt');
  await state('card editor fixed side');
  await pressDown(page, 'Escape');
  await openRow(page, 'Capital of');
  await state('card editor side with words');
  await pressDown(page, 'Escape');
  await sleep(500);
  await click(page, 'Study');
  await sleep(600);
  await state('card front with template words');
  await click(page, 'Show answer');
  await state('card back with template words');
  // Out of the review: the states after this need the app's frame.
  await page.goto(base, { waitUntil: 'networkidle0' });
}

// Pause and unpause: from the editor, the deck filter, and the editor of a cloze card.
async function walkPause({ page, base, state }) {
  await openRow(page, 'huske');
  await click(page, 'Pause', '[role=dialog] button');
  await toastsGone(page);
  await state('deck with a paused card');
  await click(page, 'Paused', '.bk-chip');
  await state('deck paused filter');
  await openRow(page, 'huske');
  await state('card editor paused');
  await pressDown(page, 'Escape');
  await click(page, 'Unpause 1 card');
  await toastsGone(page);
  await state('deck unpaused');
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
  await importFile(page, fx('cloze.apkg'));
  await click(page, 'Back to decks');
  await page.evaluate(() => [...document.querySelectorAll('.bk-row-name')].filter((a) => a.textContent.trim().startsWith('Norsk ord')).at(-1).click());
  await sleep(800);
  await openRow(page, 'Jeg');
  await state('cloze editor imported');
  await click(page, 'Pause', '[role=dialog] button');
  await toastsGone(page);
  await openRow(page, 'Jeg');
  await state('cloze editor paused');
  await pressDown(page, 'Escape');
}

// Pastes into the list in place of what it holds, the way a paste does: tabs and all.
async function paste(page, text) {
  await page.click('.bk-list-text textarea');
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  if (text) await page.keyboard.sendCharacter(text);
  await sleep(500);
}

async function ctrlEnter(page) {
  await page.keyboard.down('Control');
  await page.keyboard.press('Enter');
  await page.keyboard.up('Control');
  await sleep(900);
}

const says = (page, text) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 15000 }, text);

// "Paste a list": empty, a paste, bad lines, a CSV file, the result, Undo, and a list that is there already.
async function walkList({ page, base, state }) {
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
  await click(page, 'Import', 'nav a, nav button, [role=tab], a, button');
  await click(page, 'Paste a list');
  await state('list empty');
  await (await page.$('.bk-list input[type=file]')).uploadFile(PICTURE);
  await says(page, 'isn’t text'.replace('’', "'"));
  await state('list not a text file');
  await paste(page, 'huske\nkanskje\nselvfølgelig');
  await state('list with no cards');
  await paste(page, [
    'huske - to remember', 'kanskje - maybe', 'selvfølgelig - of course', 'vanskelig - difficult',
    'å glede seg til - to look forward to', 'lett - easy', 'tung - heavy', 'ny - new', 'gammel - old', '<b>stor</b> - big',
  ].join('\n'));
  await state('list preview');
  await paste(page, [
    'huske\tto remember', 'kanskje\tmaybe', 'vanskelig',
    'en veldig lang linje uten noe mellom ordene, som ikke kan bli et kort fordi det bare er en side',
    '\tonly a back', 'lett\teasy',
  ].join('\n'));
  await state('list with bad lines');
  await paste(page, '');
  await (await page.$('.bk-list input[type=file]')).uploadFile(WORDS_CSV);
  await says(page, 'Add 6 cards');
  await state('list from a file');
  await ctrlEnter(page);
  await says(page, 'Norsk words is in.');
  await state('list added');
  await page.keyboard.press('z');
  await says(page, 'Add 6 cards');
  await toastsGone(page);
  await ctrlEnter(page);
  await says(page, 'Norsk words is in.');
  // The same file again, into the deck it made.
  await click(page, 'Back to decks');
  await click(page, 'Import', 'nav a, nav button, [role=tab], a, button');
  await (await page.waitForSelector('input[type=file]')).uploadFile(WORDS_CSV);
  await says(page, 'Add 6 cards');
  await page.click('.bk-list .bk-select');
  await sleep(500);
  // With many decks the option is scrolled out of sight, so it is pressed where it is.
  const option = await page.waitForSelector('::-p-xpath(//*[@role="option"][contains(., "Norsk words")])');
  await state('list deck picker');
  await option.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await sleep(300);
  await option.click();
  await sleep(600);
  await says(page, '6 already there');
  await state('list all there already');
  // Import from the deck itself: the cards go in it, with no deck to choose.
  await deckByName(page, base, 'Norsk words');
  await click(page, 'Import', '.bk-bar button');
  await state('deck import empty');
  await paste(page, 'sol - sun\nmåne - moon');
  await says(page, 'Add 2 cards');
  await state('deck import preview');
  await ctrlEnter(page);
  await says(page, 'has more cards.');
  await state('deck import added');
  await page.keyboard.press('z');
  await says(page, 'Add 2 cards');
  await paste(page, '');
  await toastsGone(page);
  // An Anki file into that deck: the cards first, then the import, and Undo takes it back.
  // The first file is in another deck already, so there is nothing to confirm.
  await (await page.$('.bk-list input[type=file]')).uploadFile(fx('hard.apkg'));
  await says(page, 'Nothing new.');
  await state('deck import check with nothing new');
  await click(page, 'Back', '.bk-check-actions .btn');
  await (await page.waitForSelector('.bk-list input[type=file]')).uploadFile(fx('suspended.apkg'));
  await confirmImport(page, state, 'deck import check of an Anki file');
  await says(page, 'updated.');
  await state('deck import of an Anki file');
  await click(page, 'Undo import');
  await toastsGone(page);
}

// Export, the page to print, the line for a front that is here already, and find and replace.
async function walkTools({ page, base, vp, state }) {
  const large = async (name) => {
    if (vp.width >= 760) return;
    await textSize(page, 32);
    await state(`large text ${name}`);
    await textSize(page, 16);
  };
  const choose = async (name) => {
    await openDeckMenu(page);
    await click(page, 'Export', '[role=menuitem]');
    if (name) await click(page, name, '.bk-choice');
  };
  const printPage = async (deck, name) => {
    await deckByName(page, base, deck);
    await choose('Print');
    await page.waitForSelector('.bk-sheet-table td');
    await page.waitForFunction(() => !document.querySelector('.bk-maths-wait, .bk-print img:not([src])'), { timeout: 15000 });
    await sleep(400);
    await state(name);
  };
  await printPage('Hard cards', 'print page with long cards');
  await printPage('Maths', 'print page with maths');
  await large('print page');
  await deckByName(page, base, 'Norsk words');
  await choose();
  await state('export choices');
  await large('export choices');
  await pressDown(page, 'Escape');

  await click(page, 'Add card');
  // The front of the first card of the list.
  const front = await page.evaluate(() => document.querySelector('.bk-td-front, .bk-cr-front').textContent.trim());
  await retype(page, 0, front);
  await page.waitForSelector('.bk-same a', { timeout: 15000 });
  await state('add card that is here already');
  await large('add card that is here already');
  await click(page, 'Cancel');
  await click(page, 'Discard');

  await selectTwo(page);
  await large('cards selected');
  await click(page, 'Replace', '.bk-selbar button');
  await page.waitForSelector('[role=dialog] input');
  await state('find and replace empty');
  await page.keyboard.type('e');
  await page.keyboard.press('Tab');
  await page.keyboard.type('é');
  await page.waitForSelector('.bk-changes li', { timeout: 15000 });
  await state('find and replace preview');
  await large('find and replace');
  await click(page, 'Replace', '[role=dialog] button');
  await toastsGone(page);
  await state('cards replaced');
  await page.goto(base, { waitUntil: 'networkidle0' });
}

// Selects the first two cards of the deck on screen, with the keys a row has.
async function selectTwo(page) {
  await page.focus('.bk-table tbody [role=row], .bk-cardlist [role=row]');
  await pressDown(page, 'Space');
  await page.keyboard.down('Shift');
  await pressDown(page, 'ArrowDown');
  await page.keyboard.up('Shift');
}

const deckByName = async (page, base, name) => {
  await page.goto(`${base}#/decks`, { waitUntil: 'networkidle0' });
  await sleep(600);
  await page.evaluate((n) => [...document.querySelectorAll('.bk-row-name')].find((a) => a.textContent.trim() === n).click(), name);
  await sleep(800);
};

const openDeckMenu = async (page) => {
  await (await page.waitForSelector('[aria-label="Deck menu"]')).click();
  await sleep(600);
};

// Select cards and move them, move a deck, make a sub-deck. The decks of the walk are many by now.
async function walkMove({ page, base, state }) {
  await deckByName(page, base, 'Norsk');
  await selectTwo(page);
  await state('deck cards selected');
  await click(page, 'Move', '.bk-selbar button');
  await state('move cards picker');
  await page.keyboard.type('hard');
  await sleep(500);
  await state('move cards picker search');
  await pressDown(page, 'Enter');
  await toastsGone(page);
  await state('cards moved');
  await selectTwo(page);
  await click(page, 'Pause', '.bk-selbar button');
  await toastsGone(page);
  await state('cards paused');

  await page.focus('.bk-table tbody [role=row], .bk-cardlist [role=row]');
  await pressDown(page, 'Enter');
  await state('card editor with deck');
  // Its list of decks is not a state: uicheck reads a popover over a dialog as text half hidden. The same list is in the move sheets.
  await pressDown(page, 'Escape');

  await openDeckMenu(page);
  await click(page, 'New sub-deck', '[role=menuitem]');
  await state('new sub-deck');
  await page.keyboard.type('Adjektiv og andre ord som er vanskelige å huske');
  await pressDown(page, 'Enter');
  await toastsGone(page);
  await state('sub-deck made');
  await openDeckMenu(page);
  await click(page, 'Move deck', '[role=menuitem]');
  await state('move deck picker');
  await page.keyboard.type('hard');
  await sleep(500);
  await pressDown(page, 'Enter');
  await toastsGone(page);
  await state('deck moved');
  // The deck now sits under another: the picker has "Top level" too.
  await openDeckMenu(page);
  await click(page, 'Move deck', '[role=menuitem]');
  await state('move sub-deck picker');
  await pressDown(page, 'Escape');
}

// At scroll position 0, the first line of the card (or the top of its picture) is inside the card, and the
// header, the card and the buttons are all inside the window.
async function startInReach(page, where) {
  const wrong = await page.evaluate(() => {
    const face = document.querySelector('.bk-face');
    const at = face.scrollTop;
    face.scrollTop = 0;
    const text = document.createTreeWalker(face, NodeFilter.SHOW_TEXT, (n) => (n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)).nextNode();
    const range = document.createRange();
    range.selectNodeContents(text);
    const line = range.getClientRects()[0];
    const box = face.getBoundingClientRect();
    face.scrollTop = at;
    if (line.top < box.top - 1 || line.bottom > box.bottom + 1) return `the first line is at ${Math.round(line.top)}..${Math.round(line.bottom)}, the card at ${Math.round(box.top)}..${Math.round(box.bottom)}`;
    for (const sel of ['.bk-top', '.bk-face', '.bk-show, .rate-btn']) {
      const r = document.querySelector(sel).getBoundingClientRect();
      if (r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1 || r.height < 40) return `${sel} does not fit the window (${Math.round(r.top)}..${Math.round(r.bottom)} of ${innerHeight})`;
    }
    return null;
  });
  if (wrong) throw new Error(`${where}: ${wrong}`);
}

// Small phones and a phone on its side: checked here, not shot.
async function fitsOtherWindows(page, vp, where) {
  for (const [width, height] of [[360, 640], [844, 390]]) {
    await page.setViewport({ ...vp, width, height });
    await sleep(300);
    await startInReach(page, `${where} at ${width}x${height}`);
  }
  await page.setViewport(vp);
  await sleep(300);
}

// Cards with maths, in the order Review shows them. The second card of the cloze note comes later.
const MATHS_CARDS = [
  'maths inline',
  'maths wide',
  'maths cloze',
  'maths chemistry',
  'maths latex block',
];

async function walkMaths({ page, base, state }) {
  await page.goto(base, { waitUntil: 'networkidle0' });
  await importFile(page, fx('maths.apkg'));
  await click(page, 'Back to decks');
  await page.evaluate(() => [...document.querySelectorAll('.bk-row-name')].find((a) => a.textContent.trim() === 'Maths').click());
  await sleep(600);
  await state('deck with maths');
  // Hits with maths: "of" is in the fronts of the formula questions.
  await page.keyboard.down('Control');
  await page.keyboard.press('k');
  await page.keyboard.up('Control');
  await sleep(500);
  await page.keyboard.type('of');
  await page.waitForSelector('.bk-cmd-card', { timeout: 10000 });
  await state('search with maths');
  await pressDown(page, 'Escape');
  await click(page, 'Study');
  for (const name of MATHS_CARDS) {
    for (const side of ['front', 'back']) {
      if (side === 'back') await click(page, 'Show answer');
      // The question about chemistry is words only.
      if (name !== 'maths chemistry' || side === 'back') await page.waitForSelector('.bk-shown math, .bk-face > .bk-word math, .bk-stack > .bk-word math', { timeout: 10000 });
      await page.evaluate(() => document.fonts.ready);
      await sleep(300);
      await state(`${name} ${side}`);
      await startInReach(page, `${name} ${side}`);
    }
    await click(page, 'Good');
  }
  // A command that banki does not know shows as its source. New deck opens the card editor.
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /new deck/i.test(b.textContent)).scrollIntoView({ block: 'center' }));
  await sleep(300);
  await click(page, 'New deck');
  await page.keyboard.type('Maths');
  await pressDown(page, 'Enter');
  await sleep(800);
  await retype(page, 0, 'A minus sign from another system');
  await retype(page, 1, String.raw`\(\unicode{x2212}\)`);
  await ctrlEnter(page);
  await click(page, 'Study');
  await click(page, 'Show answer');
  await page.waitForSelector('.bk-answer .bk-maths-source', { timeout: 10000 });
  await state('maths not drawn back');
  await page.goto(base, { waitUntil: 'networkidle0' });
}

// A card's History, and Start this card again.
async function walkHistory({ page, base, state }) {
  await page.goto(`${base}#/decks`, { waitUntil: 'networkidle0' });
  await sleep(600);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /new deck/i.test(b.textContent)).scrollIntoView({ block: 'center' }));
  await sleep(300);
  await click(page, 'New deck');
  await page.keyboard.type('Norsk ord');
  await pressDown(page, 'Enter');
  await sleep(800);
  await retype(page, 0, 'huske');
  await retype(page, 1, 'to remember');
  await ctrlEnter(page);
  await click(page, 'Study');
  await click(page, 'Show answer');
  await click(page, 'Easy');
  await click(page, 'Back to decks');
  await page.evaluate(() => [...document.querySelectorAll('.bk-row-name')].findLast((a) => a.textContent.trim() === 'Norsk ord').click());
  await sleep(600);
  await openRow(page, 'huske');
  await click(page, 'History', '[role=dialog] button');
  await scrollTo(page, 'Start again', '[role=dialog] button');
  await state('card history');
  await click(page, 'Start again', '[role=dialog] button');
  await toastsGone(page);
  await state('card started again');
  await page.goto(base, { waitUntil: 'networkidle0' });
}

// The cards of hard.apkg, in the order Review shows them.
const HARD_CARDS = ['long front', 'very long front', 'wide image', 'code', 'list', 'table', 'long word', 'long cloze'];

async function walkHardCards({ page, base, vp, state }) {
  await page.goto(base, { waitUntil: 'networkidle0' });
  await importFile(page, fx('hard.apkg'));
  await click(page, 'Back to decks');
  await page.evaluate(() => [...document.querySelectorAll('.bk-row-name')].find((a) => a.textContent.trim() === 'Hard cards').click());
  await sleep(600);
  await click(page, 'Study');
  for (const name of HARD_CARDS) {
    for (const side of ['front', 'back']) {
      if (side === 'back') await click(page, 'Show answer');
      await state(`${name} ${side}`);
      await startInReach(page, `${name} ${side}`);
      await fitsOtherWindows(page, vp, `${name} ${side}`);
    }
    // A resize left the card where it was; the next card starts fresh.
    await click(page, 'Good');
  }
}

// A file with only cards banki cannot show: nothing to study. And the safety net in Review: a card that an
// edit makes into one banki cannot show has Skip in the place of Show answer.
async function walkCannotShow({ page, base, state }) {
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
  await importFile(page, fx('cannot-show.apkg'));
  await state('import result nothing to study');
  await click(page, 'Back to decks');
  await importFile(page, fx('basic-new.apkg'));
  await click(page, 'Study now');
  const edit = await page.waitForSelector('[aria-label="Edit card"]');
  await edit.click();
  await page.waitForSelector('[role=dialog] textarea');
  await sleep(800);
  await retype(page, 0, '[latex]\\begin{tikzpicture}\\end{tikzpicture}[/latex]');
  await click(page, 'Save', '[role=dialog] button');
  await toastsGone(page);
  await state('card cannot show');
}

// The parts of the review do not sit on top of each other.
async function noOverlap(page, where) {
  const wrong = await page.evaluate(() => {
    const [top, face, buttons] = ['.bk-top', '.bk-face', '.bk-show, .rate'].map((s) => document.querySelector(s).getBoundingClientRect());
    return top.bottom <= face.top + 1 && face.bottom <= buttons.top + 1 ? null : `header ends ${Math.round(top.bottom)}, card ${Math.round(face.top)}..${Math.round(face.bottom)}, buttons start ${Math.round(buttons.top)}`;
  });
  if (wrong) throw new Error(`${where}: ${wrong}`);
}

// The browser's text size at 200%: every size in rem doubles.
async function textSize(page, size) {
  const cdp = await page.createCDPSession();
  await cdp.send('Page.enable');
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: size, fixed: Math.round((size * 13) / 16) } });
  await cdp.detach();
  await sleep(500);
}

// The whole button is on the first screen, above the tab bar.
async function onFirstScreen(page, text) {
  const button = await byText(page, text);
  if (!button) throw new Error(`"${text}" is not on the first screen`);
  const wrong = await button.evaluate((e) => {
    const bar = document.querySelector('.bk-nav-main')?.getBoundingClientRect();
    const floor = bar && bar.top > innerHeight / 2 ? bar.top : innerHeight;
    const { bottom } = e.getBoundingClientRect();
    return scrollY === 0 && bottom <= floor ? null : `it ends at ${Math.round(bottom)} of ${Math.round(floor)}`;
  });
  if (wrong) throw new Error(`"${text}" is not on the first screen: ${wrong}`);
}

const openDeck = async (page, start) => {
  const found = await page.evaluate((t) => {
    const link = [...document.querySelectorAll('.bk-row-name')].find((a) => a.textContent.trim().startsWith(t));
    link?.click();
    return !!link;
  }, start);
  if (!found) throw new Error(`no deck row "${start}"`);
  await sleep(800);
};

// A big collection: 31 decks with long names, 1,147 cards due in one of them. On a phone, the main screens
// again with the text at 200%.
async function walkBigCollection({ page, base, vp, state }) {
  const phone = vp.width < 760;
  const large = async (name) => {
    if (!phone) return;
    await textSize(page, 32);
    await state(`large text ${name}`);
    if (await page.$('.bk-review')) await noOverlap(page, `large text ${name}`);
    await textSize(page, 16);
  };
  const home = async () => {
    await page.goto(base, { waitUntil: 'networkidle0' });
    await sleep(800);
  };
  await home();
  await importFile(page, fx('many-decks.apkg'));
  await state('import result many decks');
  await onFirstScreen(page, 'Study now');
  await large('import result');
  // The first deck of the file has one card and a long name.
  await click(page, 'Study now');
  await large('card front');
  await click(page, 'Show answer');
  await large('card back');
  await click(page, 'Easy');
  await state('done long name');
  await large('done');
  await click(page, 'Back to decks');
  await state('decks many');
  await large('decks');
  await openDeck(page, 'Arithmetic');
  await click(page, 'Study');
  await click(page, 'Show answer');
  await click(page, 'Good');
  // Undo shows now, beside a long name and a count over a thousand.
  await state('review long name');
  await large('review long name');
  await home();
  await openDeck(page, 'Donaudampf');
  await state('deck with cards banki cannot show');
  await large('deck');
  // The long one-word name wraps in a dialog's title, and the buttons stay in the dialog.
  for (const [item, name] of [['Delete deck', 'delete'], ['Export', 'export'], ['Move deck', 'move']]) {
    await openDeckMenu(page);
    await click(page, item, '[role=menuitem]');
    await state(`${name} a deck with a long name`);
    await pressDown(page, 'Escape');
    await page.waitForSelector('[role=dialog], [role=alertdialog]', { hidden: true });
  }
  if (phone) {
    // The editor opens with the large size already set, as for a person who has it.
    await textSize(page, 32);
    await openRow(page, 'Danube');
    await state('large text card editor');
    await textSize(page, 16);
  }
  await home();
  await click(page, 'Import');
  await large('import');
  await click(page, 'Paste a list');
  await paste(page, 'huske - to remember\nkanskje - maybe\nvanskelig');
  await large('list');
  await home();
  await click(page, 'Backup');
  await large('backup');
  await pressDown(page, 'Escape');
  await home();
  await page.keyboard.press('?');
  await sleep(500);
  await large('shortcuts');
  await click(page, 'All shortcuts');
  await large('shortcuts all');
  await pressDown(page, 'Escape');
}

const commandMenu = async (page, text) => {
  await page.keyboard.down('Control');
  await page.keyboard.press('k');
  await page.keyboard.up('Control');
  await page.waitForSelector('[cmdk-input]');
  await sleep(300);
  await page.keyboard.type(text);
};

// Ctrl+K finds cards in every deck: a few hits under the deck rows, and a word that no card has.
async function walkFind({ page, base, state }) {
  await page.goto(`${base}#/decks`, { waitUntil: 'networkidle0' });
  // A fresh page: the states before this leave a toast that stays.
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(600);
  for (const [name, text] of [['command menu card hits', 'huske'], ['command menu deck and card hits', 'hus']]) {
    await commandMenu(page, text);
    await page.waitForSelector('.bk-cmd-card');
    await sleep(400);
    await state(name);
    await pressDown(page, 'Escape');
    await page.waitForSelector('[role=dialog]', { hidden: true });
  }
  await commandMenu(page, 'qqqq');
  await says(page, 'Nothing found.');
  await state('command menu no hits');
  await pressDown(page, 'Escape');
  await page.waitForSelector('[role=dialog]', { hidden: true });
}

// The test browser has no voice. This one has two on the device and one on a server.
const VOICES = `(() => {
  const voice = (name, lang, localService) => ({ name, voiceURI: name, lang, localService, default: false });
  const voices = [voice('Nora', 'nb-NO', true), voice('Ava', 'en-GB', true), voice('Cloud', 'fr-FR', false)];
  Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => voices, speak() {}, cancel() {}, addEventListener() {}, removeEventListener() {} } });
  window.SpeechSynthesisUtterance = class {};
})();`;

// Type the answer and read aloud: the deck's options, the field, and a right and a wrong answer.
async function walkStudy({ page, base, state }) {
  const load = async () => {
    await page.goto('about:blank');
    await page.goto(`${base}#/decks`, { waitUntil: 'networkidle0' });
    await sleep(800);
  };
  const openOptions = async () => {
    await openDeckMenu(page);
    await click(page, 'Type and read aloud', '[role=menuitem]');
    await page.waitForSelector('[role=dialog] .switch');
  };
  const newDeck = async (name, front, back) => {
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /new deck/i.test(b.textContent)).scrollIntoView({ block: 'center' }));
    await sleep(300);
    await click(page, 'New deck');
    await page.keyboard.type(name);
    await pressDown(page, 'Enter');
    await sleep(800);
    await pressDown(page, 'Escape');
    await click(page, 'Add card');
    await retype(page, 0, front);
    await retype(page, 1, back);
    await ctrlEnter(page);
    await toastsGone(page);
  };
  const answer = async (name, text) => {
    await page.click('.bk-type input');
    await page.keyboard.type(text);
    await pressDown(page, 'Enter');
    await state(name);
  };

  await load();
  await newDeck('Skrive', 'to look forward to', 'å glede seg til');
  await openOptions();
  if (await page.$('[role=dialog] .bk-select')) throw new Error('with no voice and no saved language there is no list');
  await state('type and read aloud with no voice');
  await click(page, 'Type the answer', 'label');
  await click(page, 'Save', '[role=dialog] button');
  await click(page, 'Study');
  await page.waitForSelector('.bk-type input');
  await state('review type the answer');
  await answer('review typed wrong', 'a glede seg');
  await click(page, 'Again');
  await page.waitForSelector('.bk-type input');
  await answer('review typed right', 'Å glede seg til');

  const voices = await page.evaluateOnNewDocument(VOICES);
  await load();
  await newDeck('Lytte', 'kanskje', 'maybe');
  await openOptions();
  await click(page, 'Off', '.bk-select');
  await click(page, 'Norwegian', '[role=option]');
  await click(page, 'Off', '.bk-select');
  await click(page, 'British English', '[role=option]');
  await state('type and read aloud');
  await click(page, 'Save', '[role=dialog] button');
  await click(page, 'Study');
  await page.waitForSelector('[aria-label="Read the front aloud"]');
  await state('review read aloud');
  await click(page, 'Show answer');
  await page.waitForSelector('[aria-label="Read the back aloud"]');
  await state('review read aloud back');
  await page.removeScriptToEvaluateOnNewDocument(voices.identifier);
  await load();
}

// Done offers tomorrow's reviews. Two cards rated Easy come back in 8 days, so the page's clock goes 7 days on.
async function walkAhead({ page, base, state }) {
  await page.goto(`${base}#/decks`, { waitUntil: 'networkidle0' });
  await sleep(600);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /new deck/i.test(b.textContent)).scrollIntoView({ block: 'center' }));
  await sleep(300);
  await click(page, 'New deck');
  await page.keyboard.type('Reise');
  await pressDown(page, 'Enter');
  await sleep(800);
  await pressDown(page, 'Escape');
  for (const [front, back] of [['vanskelig', 'difficult'], ['å glede seg til', 'to look forward to']]) {
    await click(page, 'Add card');
    await retype(page, 0, front);
    await retype(page, 1, back);
    await ctrlEnter(page);
  }
  await click(page, 'Study');
  for (let i = 0; i < 2; i++) {
    await click(page, 'Show answer');
    await click(page, 'Easy');
  }
  await page.evaluate(() => {
    const real = Date.now;
    Date.now = () => real() + 7 * 86_400_000;
  });
  await toastsGone(page);
  await click(page, 'Back to decks');
  await deckRow(page, 'Reise');
  await click(page, 'Study');
  await says(page, "Review tomorrow's cards");
  await state('done with study ahead');
  await click(page, "Review tomorrow's cards");
  await state('study ahead card');
  await page.goto(base, { waitUntil: 'networkidle0' });
  await page.reload({ waitUntil: 'networkidle0' });
}

// Stars, tags, the filter chips and "Study these", in a deck of their own (content.md, section 20).
async function walkFilters({ page, base, vp, state }) {
  const large = async (name) => {
    if (vp.width >= 760) return;
    await textSize(page, 32);
    await state(`large text ${name}`);
    if (await page.$('.bk-review')) await noOverlap(page, `large text ${name}`);
    await textSize(page, 16);
  };
  const tagsField = async (text) => {
    await (await page.waitForSelector('[role=dialog] input[placeholder="Spaces between tags"]')).click();
    await page.keyboard.type(text);
    await sleep(300);
  };
  await page.goto(`${base}#/import/list`, { waitUntil: 'networkidle0' });
  await sleep(600);
  await paste(page, 'huske - to remember\nkanskje - maybe\nvanskelig - difficult');
  // Focus, not a press: on a phone the field can lie under the tab bar, and the letters would be screen keys.
  await page.focus('.bk-list-where .react-aria-Input');
  await page.keyboard.type('Ferie');
  // The button can lie under the tab bar of a phone.
  await ctrlEnter(page);
  await says(page, '3 cards added');
  await click(page, 'Back to decks');
  await deckRow(page, 'Ferie');
  await openRow(page, 'huske');
  await tagsField('verb norsk::a1');
  await click(page, 'Star', '[role=dialog] button');
  await toastsGone(page);
  await state('card editor tags and star');
  await click(page, 'Save');
  await toastsGone(page);
  // Two rows, one with tags and one without.
  await page.focus('.bk-table tbody [role=row], .bk-cardlist [role=row]');
  await pressDown(page, 'Space');
  await page.keyboard.down('Shift');
  await pressDown(page, 'ArrowDown');
  await page.keyboard.up('Shift');
  await click(page, 'Tags', '.bk-selbar button');
  await tagsField('norsk::a2');
  await state('tags for selected cards');
  await pressDown(page, 'Enter');
  await toastsGone(page);

  // Eight lapses make "Often forgotten": rate the one card Again and Easy in runs of its own.
  await page.type('.bk-search input', 'huske');
  await sleep(600);
  await click(page, 'Study these');
  for (let i = 0; i < 9; i++) {
    for (const key of i === 0 ? ['4'] : ['1', '4']) {
      await pressDown(page, 'Space');
      await pressDown(page, key);
    }
    await says(page, "That's all of them.");
    if (i === 0) await state('done after study these');
    await click(page, 'Back to deck');
    if (i < 8) await click(page, 'Study these');
  }
  await page.click('.bk-search-clear');
  await sleep(600);
  await state('deck filters');
  await large('deck filters');
  await click(page, 'Tags', '.bk-chip-tag');
  await state('tag picker');
  await click(page, 'norsk', '[role=option]');
  await state('deck tag filter');
  await click(page, 'Starred', '.bk-chip');
  await page.type('.bk-search input', 'maybe');
  await sleep(600);
  await state('deck filters no match');
  await click(page, 'Starred', '.bk-chip');
  await click(page, 'Study these');
  await state('study these card');
  await large('study these card');
  await page.goto(base, { waitUntil: 'networkidle0' });
}

const deckRow = async (page, name) => {
  await page.evaluate((n) => [...document.querySelectorAll('.bk-row-name')].find((a) => a.textContent.trim() === n).click(), name);
  await sleep(800);
};

// Progress: with too few reviews, then with a share to show, for all decks and for one.
async function walkProgress({ page, base, vp, state }) {
  await deckByName(page, base, 'Hard cards');
  await openDeckMenu(page);
  await click(page, 'Progress', '[role=menuitem]');
  await state('progress of a deck with too few reviews');
  await page.goto(`${base}#/import/list`, { waitUntil: 'networkidle0' });
  await sleep(600);
  const words = ['huske - to remember', 'kanskje - maybe', 'selvfølgelig - of course', 'vanskelig - difficult', 'å glede seg til - to look forward to', 'lett - easy', 'tung - heavy', 'ny - new', 'gammel - old', 'stor - big'];
  // Ten words, both ways round: twenty cards, enough to say a percentage.
  await paste(page, [...words, ...words.map((w) => w.split(' - ').reverse().join(' - '))].join('\n'));
  // On a phone the name field can lie under the tab bar.
  const name = await page.waitForSelector('.bk-list-where input');
  await name.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await name.click({ clickCount: 3 });
  await page.keyboard.type('Uke');
  await ctrlEnter(page);
  await says(page, 'Uke is in.');
  await click(page, 'Back to decks');
  await deckRow(page, 'Uke');
  // Twenty new cards on one day, and their reviews two weeks later. One is forgotten.
  const rateRun = async (keys) => {
    await click(page, 'Study');
    for (let i = 0; i < 60; i++) {
      const show = await byText(page, 'Show answer');
      if (!show) break;
      await page.keyboard.press('Space');
      await sleep(150);
      await page.keyboard.press(keys(i));
      await sleep(250);
    }
  };
  await openDeckMenu(page);
  await click(page, 'New cards a day', '[role=menuitem]');
  await state('new cards a day and order');
  await page.keyboard.down('Control');
  await pressDown(page, 'a');
  await page.keyboard.up('Control');
  await page.keyboard.type('20');
  await pressDown(page, 'Enter');
  await rateRun(() => '4');
  await page.evaluate(() => {
    const real = Date.now;
    Date.now = () => real() + 14 * 86_400_000;
  });
  await click(page, 'Back to decks');
  await deckRow(page, 'Uke');
  await rateRun((i) => (i === 3 ? '1' : '3'));
  await toastsGone(page);
  await click(page, 'Back to decks');
  await click(page, 'Progress', 'nav a, a');
  await state('progress');
  await page.focus('.bk-bars[role]');
  await pressDown(page, 'ArrowRight');
  await pressDown(page, 'ArrowRight');
  await state('progress chart with a picked day');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await sleep(300);
  await state('progress end');
  await page.evaluate(() => window.scrollTo(0, 0));
  if (vp.isMobile) {
    await textSize(page, 32);
    await state('large text progress');
    await textSize(page, 16);
  }
  await page.click('.bk-scope .bk-select');
  await sleep(800);
  await state('progress deck picker');
  await pressDown(page, 'Escape');
  await page.goto(base, { waitUntil: 'networkidle0' });
}

// The database worker dies as it starts: the decks do not open.
async function walkStoreError({ page, base, state }) {
  await page.evaluateOnNewDocument(() => {
    // banki logs the fault, which is the point here, not a finding.
    console.error = () => {};
    window.Worker = class {
      constructor() { setTimeout(() => this.onerror?.({ message: 'no database (walk)' }), 50); }
      postMessage() {}
      terminate() {}
    };
  });
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(800);
  await state('decks did not open');
}

async function walkEmpty({ page, base, state }) {
  await state('decks empty');
  await click(page, 'Progress', 'nav a, a');
  await state('progress with no decks');
  await page.goto(base, { waitUntil: 'networkidle0' });
}

// Import, the deck page, one study run and Backup.
async function walkStart({ page, base, state }) {
  await click(page, 'Import');
  await state('import');
  await (await page.waitForSelector('input[type=file]')).uploadFile(PICTURE);
  await page.waitForFunction(() => /isn.t an Anki deck/i.test(document.body.innerText), { timeout: 15000 });
  await state('import error');
  await page.goto(base, { waitUntil: 'networkidle0' });

  await importFile(page, fx('subdecks.apkg'));
  await state('import result several decks');
  await importFile(page, fx('basic-new.apkg'));
  await state('import result one deck');
  // Undo takes it back, and the same file comes in again.
  await click(page, 'Undo import');
  await state('import removed toast');
  await toastsGone(page);
  await importFile(page, fx('basic-new.apkg'));
  await importFile(page, fx('basic-no-scheduling.apkg'), { ask: 'import deck already here', state });
  await state('import result no history');
  await importFile(page, fx('reimport-v1.apkg'));
  await importFile(page, fx('reimport-v2.apkg'), { onAsk: 'Update it', state });
  await state('import result update');

  await click(page, 'Back to decks');
  await state('decks with sub-decks');

  // Search by touch, and a deck that is gone.
  await (await page.$('[aria-label="Search"]')).click();
  await page.waitForSelector('[cmdk-input]');
  await sleep(500);
  await state('command menu from search');
  await pressDown(page, 'Escape');
  await page.waitForSelector('[role=dialog]', { hidden: true });
  await page.evaluate(() => { location.hash = '#/deck/999999'; });
  await sleep(600);
  await state('deck that is gone');
  await click(page, 'Back to decks');

  // The parent deck "Norsk" (it has sub-decks), by name.
  const opened = await page.evaluate(() => {
    const link = [...document.querySelectorAll('.bk-row-name')].find((a) => a.textContent.trim() === 'Norsk');
    link?.click();
    return !!link;
  });
  if (!opened) throw new Error('no deck row named "Norsk" on the deck list');
  await sleep(800);
  await state('deck');

  // The card editor and the deck menu. A card row must open the editor. If it does not,
  // finish the walk first, then fail.
  let editorFailed = false;
  const row = await page.$('.bk-tr, .bk-cardrow');
  if (!row) throw new Error('the deck page has no card row to open');
  await row.click();
  try {
    await page.waitForSelector('[role=dialog]', { timeout: 5000 });
    await sleep(800);
    await state('card editor');
    await page.keyboard.press('Escape');
  } catch { editorFailed = true; }
  await sleep(500);
  const menu = await page.$('[aria-label="Deck menu"]');
  if (!menu) throw new Error('the deck page has no deck menu button');
  await menu.click();
  await sleep(700);
  await state('deck menu');
  await page.keyboard.press('Escape');
  await sleep(500);

  await click(page, 'Study');
  await sleep(600);
  await state('card front');
  await click(page, 'Show answer');
  await state('card back');
  await click(page, 'Good');
  await page.click('.bk-undo');
  await sleep(600);
  await state('card undo toast');
  for (let i = 0; i < 30; i++) {
    const good = await byText(page, 'Good');
    if (!good) break;
    await good.click();
    await sleep(350);
    const show = await byText(page, 'Show answer');
    if (show) { await show.click(); await sleep(250); }
  }
  await state('done for today');

  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
  await click(page, 'Backup');
  await state('backup');
  await pressDown(page, 'Escape');
  if (editorFailed) throw new Error('A card row did not open the card editor.');
}

async function walkShortcuts({ page, base, state }) {
  await page.goto(`${base}#/decks`, { waitUntil: 'networkidle0' });
  await sleep(600);
  await page.keyboard.press('?');
  await sleep(500);
  await state('shortcuts');
  await click(page, 'All shortcuts');
  await state('shortcuts all');
  await pressDown(page, 'Escape');
}

async function walkNewDeck({ page, base, state }) {
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
  const newDeck = (await byText(page, '+ New deck')) || (await byText(page, 'New deck'));
  if (newDeck) { await newDeck.click(); await sleep(500); await state('new deck'); await pressDown(page, 'Escape'); }
}

async function walkOtherTabs({ page, base, state }) {
  // Decks in IndexedDB beside the ones in OPFS, as an older banki's second tab left them.
  const load = async () => {
    await page.goto('about:blank');
    await page.goto(base, { waitUntil: 'networkidle0' });
    await sleep(800);
  };
  const noOpfs = await page.evaluateOnNewDocument(NO_OPFS);
  await load();
  await importFile(page, fx('basic-new.apkg'));
  await page.removeScriptToEvaluateOnNewDocument(noOpfs.identifier);
  await load();
  await state('decks with others apart');

  // Another tab has the decks: this page takes the lock before banki's worker asks for it.
  const hold = await page.evaluateOnNewDocument("navigator.locks?.request('banki-store', () => new Promise(() => {}));");
  await load();
  await page.waitForFunction(() => document.body.innerText.includes('open in another tab'), { timeout: 15000 });
  await state('open in another tab');
  await toHash(page, '#/settings');
  await state('settings in another tab');
  await page.removeScriptToEvaluateOnNewDocument(hold.identifier);
}

async function walkInstall({ page, base, state }) {
  await installStates(page, base, state);
  // Its last toast stays until a reload.
  await page.goto('about:blank');
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
}

// The walk in its order. Each part starts on a page it opens itself. `needs`: parts whose decks it uses.
// `empty`: it starts with no decks. The last part breaks the store, so nothing can come after it.
const PARTS = {
  empty: { run: walkEmpty, empty: true },
  sync: { run: walkSync, empty: true },
  start: { run: walkStart, empty: true },
  settings: { run: walkSettings },
  shortcuts: { run: walkShortcuts },
  hard: { run: walkHardCards },
  pictures: { run: walkPictures },
  occlusion: { run: walkOcclusion },
  cloze: { run: walkCloze, needs: ['occlusion'] },
  'new-deck': { run: walkNewDeck },
  editor: { run: walkEditor },
  pause: { run: walkPause, needs: ['editor'] },
  find: { run: walkFind, needs: ['pictures', 'editor'] },
  templates: { run: walkTemplates },
  maths: { run: walkMaths },
  move: { run: walkMove },
  history: { run: walkHistory },
  'cannot-show': { run: walkCannotShow },
  list: { run: walkList },
  tools: { run: walkTools, needs: ['maths', 'list'] },
  install: { run: walkInstall },
  ahead: { run: walkAhead },
  progress: { run: walkProgress },
  filters: { run: walkFilters },
  study: { run: walkStudy },
  'other-tabs': { run: walkOtherTabs },
  big: { run: walkBigCollection },
  'store-error': { run: walkStoreError },
};
export const partNames = Object.keys(PARTS);
/** The audit runs these two at the same time, each in a browser of its own. Together they are the whole walk. */
export const halves = [partNames.slice(0, partNames.indexOf('templates')), partNames.slice(partNames.indexOf('templates'))];

/** The decks of `walkStart` and `walkHardCards`, for a run that leaves those out. */
async function seed(page, base) {
  for (const file of ['subdecks.apkg', 'basic-new.apkg', 'hard.apkg']) await importFile(page, fx(file));
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(600);
}

export default async function walk({ page, base, mode, vp, state, parts = process.env.WALK_PARTS?.split(',') }) {
  await page.goto(base, { waitUntil: 'networkidle0' });
  await sleep(800);

  if (mode.name !== 'default') {
    // The owner's path: first visit, then one import, in each plain-http mode.
    await state('first visit');
    await importFile(page, fx('basic-new.apkg'));
    await state('import result');
    await click(page, 'Back to decks');
    await state('decks');
    await click(page, 'Progress', 'nav a, a');
    await state('progress');
    return;
  }

  // `WALK_PARTS`: only these, with no check in the parts that they need.
  const wanted = parts ?? partNames;
  const unknown = wanted.filter((name) => !PARTS[name]);
  if (unknown.length) throw new Error(`no such part: ${unknown.join(', ')}; there are ${partNames.join(', ')}`);
  const needed = new Set(wanted);
  for (const name of [...partNames].reverse()) if (needed.has(name)) PARTS[name].needs?.forEach((n) => needed.add(n));
  let seeded = needed.has('start') && needed.has('hard');
  for (const name of partNames.filter((n) => needed.has(n))) {
    if (!seeded && !PARTS[name].empty) {
      await seed(page, base);
      seeded = true;
    }
    await PARTS[name].run({ page, base, vp, state: wanted.includes(name) ? state : async () => {} });
  }
}
