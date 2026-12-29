// The keyboard paths in a real browser, with the keyboard only: `just keys`.
// Builds into a temp folder, serves it on a free port, drives Chromium, and stops both at the end.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { build } from 'vite';
import { soundSteps } from './sound.mjs';
import { speechSteps } from './speech.mjs';

const APP = path.resolve(import.meta.dirname, '..');
const fx = (name) => path.join(APP, 'tests/fixtures/apkg', name);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json' };
const step = (text) => console.log(`ok  ${text}`);

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-keys-'));
const dist = path.join(temp, 'dist');
let server = null;
let browser = null;

try {
  await build({ root: APP, configFile: path.join(APP, 'vite.config.ts'), logLevel: 'silent', build: { outDir: dist } });
  server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
    const file = path.join(dist, path.normalize(`/${name}`));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${server.address().port}/`;
  browser = await puppeteer.launch({
    executablePath: process.env.CHROMIUM || execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim(),
    args: ['--no-sandbox'],
    userDataDir: path.join(temp, 'profile'),
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // This server is a static host: the request that asks for a banki server fails, as it should.
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url?.endsWith('/api/hello')) errors.push(m.text()); });

  /** Waits until `check` (run in the page) is true. On failure says where focus and the page were. */
  const until = async (what, check, ...args) => {
    try {
      await page.waitForFunction(check, { timeout: 8000 }, ...args);
    } catch {
      const at = await page.evaluate(() => `${location.hash} focus: ${document.activeElement?.tagName} "${document.activeElement?.textContent.trim().slice(0, 80)}"`);
      throw new Error(`timed out: ${what} (${at})`);
    }
  };
  const press = async (key, mod) => {
    if (mod) await page.keyboard.down(mod);
    await page.keyboard.press(key);
    if (mod) await page.keyboard.up(mod);
  };
  const sees = (text) => until(`text "${text}"`, (t) => document.body.innerText.includes(t), text);
  const at = (hash) => until(`address ${hash}`, (re) => new RegExp(re).test(location.hash), hash);
  const focusOn = (text) => until(`focus on "${text}"`, (t) => document.activeElement !== document.body && document.activeElement.textContent.includes(t), text);
  /** The deck row with this name has focus itself. */
  const onRow = (name) => until(`focus on the row ${name}`, (n) => document.activeElement?.getAttribute('role') === 'row' && document.activeElement.querySelector('.bk-row-name')?.textContent === n, name);
  const noDialog = () => until('no dialog', () => !document.querySelector('[role=dialog], [role=alertdialog]'));
  /** Tab until the control with this text has focus. */
  const tabTo = async (text) => {
    for (let i = 0; i < 40; i++) {
      if (await page.evaluate((t) => document.activeElement?.textContent.trim() === t, text)) return;
      await press('Tab');
    }
    throw new Error(`Tab does not reach "${text}"`);
  };
  const open = async () => {
    await page.goto(base, { waitUntil: 'networkidle0' });
    await until('Decks', () => !!document.querySelector('.bk-row-name, .bk-empty'));
  };

  const addCard = async (front, back) => {
    await press('n');
    await until('the front field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
    await page.keyboard.type(front);
    // The front's sound button and picture button, then the back.
    await press('Tab');
    await until('the sound button has focus', () => document.activeElement?.getAttribute('aria-label') === 'Add a sound to the front');
    await press('Tab');
    await until('the picture button has focus', () => document.activeElement?.getAttribute('aria-label') === 'Add a picture to the front');
    // Hide this, then the back.
    await press('Tab');
    await focusOn('Hide this');
    await press('Tab');
    await page.keyboard.type(back);
    await press('Enter', 'Control');
    await noDialog();
  };
  const newDeck = async (button, name, cards) => {
    await tabTo(button);
    await press('Enter');
    await until('the name field has focus', () => document.activeElement?.tagName === 'INPUT');
    await page.keyboard.type(name);
    await press('Enter');
    // The card editor opens at once. Esc leaves you on the deck.
    await at('^#/deck/\\d+/add$');
    await until('the front field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
    await press('Escape');
    await at('^#/deck/\\d+$');
    await noDialog();
    for (const [front, back] of cards) await addCard(front, back);
    await press('Escape');
    await at('^#/decks$');
  };

  await open();
  await newDeck('Start a new deck', 'Norsk', [['huske', 'to remember'], ['kanskje', 'maybe']]);
  await newDeck('New deck', 'Substantiv', [['bil', 'car']]);
  step('two decks and three cards, made with the keyboard');

  // Open banki, press S, study, and come back.
  await open();
  await press('s');
  await at('^#/review/');
  await sees('Show answer');
  for (let i = 0; i < 16 && (await page.evaluate(() => location.hash.startsWith('#/review'))); i++) {
    await press('Space');
    await until('rate buttons', () => !!document.querySelector('.rate'));
    await press('3');
    await until('the next card', () => !location.hash.startsWith('#/review') || !document.querySelector('.rate'));
  }
  await at('^#/done$');
  await sees('Norsk is done for today.');
  await press('Enter');
  await at('^#/decks$');
  await onRow('Norsk');
  step('S, Space and 3 until done, Enter: focus is on the Norsk row');

  // S, N and I on a row are keys, not the start of a deck name.
  await press('ArrowDown');
  await onRow('Substantiv');
  await press('n');
  await at('^#/deck/\\d+/add$');
  await sees('Add card');
  assert.equal(await page.evaluate(() => document.querySelector('h1').textContent), 'Substantiv', 'N adds to the row in focus');
  await until('the front field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
  await press('Escape');
  await noDialog();
  await press('Escape');
  await at('^#/decks$');
  await until('Decks', () => !!document.querySelector('.bk-row-name'));
  await press('ArrowDown');
  await onRow('Norsk');
  await press('s');
  await at('^#/(review/\\d+|done)$');
  await sees('Norsk');
  await press('Escape');
  await at('^#/decks$');
  await onRow('Norsk');
  await press('i');
  await at('^#/import$');
  step('N and S work on a row, Down goes to the first row, I opens Import');

  const importFile = async (file, button = 'Study now') => {
    await sees('Choose a file');
    await tabTo('Choose a file');
    const [chooser] = await Promise.all([page.waitForFileChooser(), press('Enter')]);
    await chooser.accept([fx(file)]);
    await sees(button);
    await focusOn(button);
  };
  // Nothing to study: the main button is Back to decks, and it has focus.
  await importFile('cannot-show.apkg', 'Back to decks');
  await press('Enter');
  await at('^#/decks$');
  step('Enter on the result of a file with nothing to show goes to the decks');

  await until('Decks', () => !!document.querySelector('.bk-row-name'));
  await press('i');
  await importFile('basic-new.apkg');
  await press('Enter');
  await at('^#/review/');
  step('Enter on the import result studies');

  // An edit that banki cannot show is the one way a run still meets such a card.
  await sees('Show answer');
  await press('e');
  await until('the editor', () => !!document.querySelector('[role=dialog] textarea'));
  await until('the front field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
  await press('a', 'Control');
  await page.keyboard.type('[latex]\\begin{tikzpicture}\\end{tikzpicture}[/latex]');
  await press('Enter', 'Control');
  await sees("banki can't show this card type yet.");
  const left = () => page.$eval('.bk-left', (e) => parseInt(e.textContent, 10));
  const cards = await left();
  await press('Space');
  await until('one card fewer', (n) => !location.hash.startsWith('#/review') || parseInt(document.querySelector('.bk-left').textContent, 10) === n - 1, cards);
  step('Space skips a card banki cannot show, once');

  await open();
  await until('Decks', () => !!document.querySelector('.bk-row-name'));
  await press('ArrowDown');
  await until('a row has focus', () => document.activeElement?.getAttribute('role') === 'row');
  // Down to the deck from the file, then open it.
  for (let i = 0; i < 10 && !(await page.evaluate(() => document.activeElement.textContent.includes('Norsk ord'))); i++) await press('ArrowDown');
  await onRow('Norsk ord');
  await press('ArrowRight');
  await at('^#/deck/\\d+$');
  await until('the cards', () => !!document.querySelector('.bk-table tbody [role=row]'));
  await press('/');
  await until('the search field has focus', () => document.activeElement?.tagName === 'INPUT');
  await press('ArrowDown');
  await until('the first card row has focus', () => document.activeElement === document.querySelector('.bk-table tbody [role=row]'));
  await press('s');
  await at('^#/review/');
  await press('Escape');
  step('Down from the search field goes to the first card, and S still studies there');

  // Select cards with the keyboard, move them, and undo.
  await open();
  await press('ArrowDown');
  await until('a row has focus', () => document.activeElement?.getAttribute('role') === 'row');
  for (let i = 0; i < 10 && !(await page.evaluate(() => document.activeElement.textContent.includes('Norsk ord'))); i++) await press('ArrowDown');
  await press('ArrowRight');
  await at('^#/deck/\\d+$');
  await until('the cards', () => !!document.querySelector('.bk-table tbody [role=row]'));
  await press('/');
  await until('the search field has focus', () => document.activeElement?.tagName === 'INPUT');
  await press('ArrowDown');
  await until('the first card row has focus', () => document.activeElement === document.querySelector('.bk-table tbody [role=row]'));
  // The first card is the one that banki cannot show now, so its editor has no text field. Start on the second.
  await press('ArrowDown');
  const selected = (n) => until(`${n} selected`, (t) => (document.querySelector('.bk-selbar-n')?.textContent ?? '0 selected') === t, `${n} selected`);
  await press('Space');
  await selected(1);
  await press('ArrowDown', 'Shift');
  await selected(2);
  await press('Enter');
  await until('the editor opens on a selected row', () => document.activeElement?.tagName === 'TEXTAREA');
  await press('Escape');
  await noDialog();
  await selected(2);
  await press('Escape');
  await selected(0);
  assert.ok(await page.evaluate(() => location.hash.startsWith('#/deck/')), 'Esc clears the selection, and stays on the deck');
  await press('a', 'Control');
  await selected(5);
  await press('m');
  await until('focus in the deck list', () => document.activeElement?.getAttribute('role') === 'option');
  for (let i = 0; i < 10 && !(await page.evaluate(() => document.activeElement.textContent.includes('Substantiv'))); i++) await press('ArrowDown');
  await press('Enter');
  await sees('5 cards moved to Substantiv.');
  await sees('No cards yet.');
  step('Space, Shift+Down, Enter, Esc, Ctrl+A and M: select and move with the keyboard');

  await open();
  await press('k', 'Control');
  await until('the command field has focus', () => document.activeElement?.hasAttribute('cmdk-input'));
  const items = () => page.$$eval('[cmdk-item]', (rows) => rows.map((r) => r.textContent.replace(/^\P{L}+/u, '')));
  const typed = async (text) => {
    await press('a', 'Control');
    await page.keyboard.type(text);
    await new Promise((r) => setTimeout(r, 200));
    return items();
  };
  const part = await typed('stant');
  assert.ok(part.includes('Substantiv') && !part.includes('Norsk'), `part of a word: ${part}`);
  assert.deepEqual(await typed('sbt'), [], 'scattered letters find nothing');
  await sees('Nothing found.');
  await press('Escape');
  await noDialog();
  step('Ctrl+K: start of a word or part of one, not scattered letters');

  // A card of any deck, by its words. Enter opens its editor, and Esc goes back to where you were.
  const find = async (text) => {
    await press('k', 'Control');
    await until('the command field has focus', () => document.activeElement?.hasAttribute('cmdk-input'));
    await page.keyboard.type(text);
    await until('the card', (t) => document.querySelector('[cmdk-item][data-selected=true] .bk-cmd-front')?.textContent === t, 'kanskje');
    await press('Enter');
    await at('^#/deck/\\d+/card/\\d+$');
    await sees('Edit card');
    await until('the front field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
    await press('Escape');
    await noDialog();
  };
  await open();
  await find('kansk');
  await at('^(#/decks)?$');
  await press('i');
  await at('^#/import$');
  await find('KANSKJE');
  await at('^#/import$');
  step('Ctrl+K finds a card, Enter opens it, Esc goes back');

  // Tomorrow's reviews from Done. Two cards rated Easy come back in 8 days, so the page's clock goes 7 days on.
  await open();
  await newDeck('New deck', 'Reise', [['billett', 'ticket'], ['koffert', 'suitcase']]);
  const onDeck = async () => {
    await until('Decks', () => !!document.querySelector('.bk-row-name'));
    await press('ArrowDown');
    await until('a row has focus', () => document.activeElement?.getAttribute('role') === 'row');
    for (let i = 0; i < 12 && !(await page.evaluate(() => document.activeElement.textContent.includes('Reise'))); i++) await press('ArrowDown');
    await onRow('Reise');
  };
  const rateEasy = async () => {
    // The address changes before the card is on screen.
    await until('the card is up', () => !!document.querySelector('.bk-show'));
    await press('Space');
    await until('rate buttons', () => !!document.querySelector('.rate'));
    await press('4');
  };
  await onDeck();
  await press('s');
  await at('^#/review/');
  await rateEasy();
  await until('the second card', () => !document.querySelector('.rate'));
  await rateEasy();
  await at('^#/done$');
  await press('Enter');
  await at('^#/decks$');
  await page.evaluate(() => {
    const real = Date.now;
    Date.now = () => real() + 7 * 86_400_000;
  });
  await onDeck();
  await press('s');
  await sees("Review tomorrow's cards");
  await tabTo("Review tomorrow's cards");
  await press('Enter');
  await at('^#/review/');
  // Ctrl+K works in a review too: the editor, and back to the same card with its new words.
  await sees('Show answer');
  await press('k', 'Control');
  await until('the command field has focus', () => document.activeElement?.hasAttribute('cmdk-input'));
  await page.keyboard.type('billett');
  await until('the card', () => !!document.querySelector('[cmdk-item][data-selected=true] .bk-cmd-front'));
  await press('Enter');
  await until('the front field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
  await press('a', 'Control');
  await page.keyboard.type('billett til toget');
  await press('Enter', 'Control');
  await noDialog();
  await at('^#/review/');
  await until('the new words', () => document.querySelector('.bk-face')?.textContent.includes('billett til toget'));
  step("Study tomorrow's cards from Done, and edit one through Ctrl+K");
  await page.reload({ waitUntil: 'networkidle0' });

  // Star with F in the list and in Review, then the Starred chip and Study these, all by keyboard.
  await open();
  await onDeck();
  await press('ArrowRight');
  await at('^#/deck/\\d+$');
  await until('the cards', () => !!document.querySelector('.bk-table tbody [role=row]'));
  await press('/');
  await until('the search field has focus', () => document.activeElement?.tagName === 'INPUT');
  await press('ArrowDown');
  await until('the first card row has focus', () => document.activeElement === document.querySelector('.bk-table tbody [role=row]'));
  await press('f');
  await sees('Card starred.');
  await sees('Starred · 1');
  await tabTo('Starred · 1');
  await press('Enter');
  await sees('Study these · 1');
  await tabTo('Study these · 1');
  await press('Enter');
  await at('^#/review/');
  await sees('Show answer');
  const starred = () => page.$eval('.bk-star', (e) => e.getAttribute('aria-pressed'));
  assert.equal(await starred(), 'true');
  await press('f');
  await sees('Star removed.');
  assert.equal(await starred(), 'false');
  await press('f');
  await until('the star is back', () => document.querySelector('.bk-star')?.getAttribute('aria-pressed') === 'true');
  await press('Space');
  await until('rate buttons', () => !!document.querySelector('.rate'));
  await press('3');
  await at('^#/done$');
  await sees("That's all of them.");
  await press('Enter');
  await at('^#/deck/\\d+$');
  await sees('Study these · 1');
  step('F stars in the list and in Review, Study these runs the shown card, Enter goes back to the same filter');
  await page.reload({ waitUntil: 'networkidle0' });

  await open();
  await press('i');
  await sees('Choose a file');
  await tabTo('Paste a list or open a CSV');
  await press('Enter');
  await at('^#/import/list$');
  await until('the list field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
  await page.keyboard.type('sol - sun\nmåne - moon');
  await sees('Add 2 cards');
  for (let i = 0; i < 10 && !(await page.evaluate(() => document.activeElement?.matches('input[type=text], input:not([type])'))); i++) await press('Tab');
  await page.keyboard.type('Himmel');
  await press('Enter', 'Control');
  await sees('2 cards added');
  await focusOn('Study now');
  await press('z');
  await sees('List taken back.');
  await sees('Add 2 cards');
  await tabTo('Add 2 cards');
  await press('Enter');
  await sees('2 cards added');
  await focusOn('Study now');
  await press('Enter');
  await at('^#/review/');
  step('a list: from Import to review with the keyboard only, and Z takes it back');

  await open();
  await press('ArrowDown');
  await press('Enter');
  await at('^#/deck/\\d+$');
  await sees('Add card');
  await press('i');
  await at('^#/deck/\\d+/import$');
  await until('the list field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
  await page.keyboard.type('stjerne - star');
  await sees('Add 1 card');
  await press('Enter', 'Control');
  await sees('has more cards.');
  await press('z');
  await sees('List taken back.');
  await press('Escape');
  await at('^#/deck/\\d+$');
  step('I on a deck imports to that deck, and Esc goes back to it');

  // Anki's type cards: the field has the focus, Enter shows the answer, and the number keys rate at once.
  await open();
  await press('i');
  await importFile('reversed-and-typein.apkg');
  await press('Enter');
  await at('^#/review/');
  const field = () => page.evaluate(() => !!document.querySelector('.bk-type input'));
  /** Rate cards Easy until one with a field is up. */
  const toTypeCard = async () => {
    for (let i = 0; i < 12; i++) {
      await sees('Show answer');
      if (await field()) return;
      await press('Space');
      await until('rate buttons', () => !!document.querySelector('.rate'));
      await press('4');
      await until('the next card', () => !document.querySelector('.rate'));
    }
    throw new Error('no card with a field to type in');
  };
  await toTypeCard();
  await until('the answer field has focus', () => document.activeElement?.matches('.bk-type input'));
  // Digits and letters of screen keys are text here.
  await page.keyboard.type('1 sez');
  assert.equal(await page.$eval('.bk-type input', (e) => e.value), '1 sez');
  await press('Enter');
  await until('rate buttons', () => !!document.querySelector('.rate'));
  await until('the typed line', () => document.querySelector('.bk-compared del, .bk-compared ins'));
  await until('the words for a screen reader', () => document.querySelector('.bk-said').textContent.startsWith('Not the same. You typed 1 sez.'));
  await press('3');
  await until('the next card', () => !document.querySelector('.rate'));
  await toTypeCard();
  await until('the answer field is empty, with focus', () => document.activeElement?.matches('.bk-type input') && document.activeElement.value === '');
  await press('z', 'Control');
  await until('the rating is taken back', () => !!document.querySelector('.rate'));
  assert.ok(!(await page.$('.bk-compared')), 'what was typed is not kept');
  step('type the answer: Enter, 3, Ctrl+Z, with the keyboard only');

  // Find and replace, the export choices and the page to print, on the deck of that list.
  await open();
  await press('k', 'Control');
  await until('the command field has focus', () => document.activeElement?.hasAttribute('cmdk-input'));
  await page.keyboard.type('Himmel');
  await until('the deck', () => document.querySelector('[cmdk-item][data-selected=true]')?.textContent.includes('Himmel'));
  await press('Enter');
  await at('^#/deck/\\d+$');
  await until('the cards', () => !!document.querySelector('.bk-table tbody [role=row]'));
  await press('a', 'Control');
  await until('2 selected', () => document.querySelector('.bk-selbar-n')?.textContent === '2 selected');
  await page.focus('.bk-selbar-count button');
  await tabTo('Replace');
  await press('Enter');
  await until('the find field has focus', () => document.activeElement?.tagName === 'INPUT');
  await page.keyboard.type('sun');
  await press('Tab');
  await page.keyboard.type('sunshine');
  await sees('1 card will change.');
  await press('Enter');
  await sees('Changed 1 card.');
  await noDialog();
  await sees('sunshine');
  await press('n');
  await until('the front field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
  await page.keyboard.type('sol');
  await sees('Already in this deck');
  await tabTo('Already in this deck');
  await press('Enter');
  await sees('Discard this card?');
  await new Promise((r) => setTimeout(r, 400));
  await tabTo('Discard');
  await press('Enter');
  await at('^#/deck/\\d+/card/\\d+$');
  await sees('Edit card');
  await until('the front field has focus', () => document.activeElement?.tagName === 'TEXTAREA' && document.activeElement.value === 'sol');
  await press('Escape');
  await noDialog();
  await at('^#/deck/\\d+$');
  await page.focus('[aria-label="Deck menu"]');
  await press('Enter');
  await until('the menu', () => document.activeElement?.getAttribute('role') === 'menuitem');
  for (let i = 0; i < 10 && !(await page.evaluate(() => document.activeElement.textContent === 'Export')); i++) await press('ArrowDown');
  await press('Enter');
  await until('the first choice has focus', () => document.activeElement?.textContent.startsWith('Anki file'));
  await press('Tab');
  await press('Tab');
  await focusOn('Print');
  await press('Enter');
  await at('^#/print/\\d+$');
  await sees('sunshine');
  await focusOn('Print');
  await press('Escape');
  await at('^#/deck/\\d+$');
  step('replace, the line for a front that is here, export and the page to print, by keyboard');

  // A dialog opens on its first control, and so does a bottom sheet on a phone.
  await open();
  await press('Tab');
  await tabTo('Settings');
  await press('Enter');
  await at('^#/settings$');
  await until('the choices', () => !!document.querySelector('.bk-set-hour'));
  // Tab goes to the chosen one of a group, and the arrows pick another.
  for (let i = 0; i < 20 && !(await page.evaluate(() => document.activeElement?.value === '90')); i++) await press('Tab');
  await press('ArrowRight');
  await until('95% is picked', () => document.querySelector('input[value="95"]')?.checked);
  await tabTo('About banki');
  await press('Enter');
  await until('focus inside the About dialog', () => document.activeElement?.matches('[role=dialog] a, [role=dialog] button'));
  await press('Escape');
  await noDialog();
  await page.reload({ waitUntil: 'networkidle0' });
  await until('95% after a reload', () => document.querySelector('input[value="95"]')?.checked);
  await press('Escape');
  await at('^#/decks$');
  step('Settings by keyboard: a choice with the arrows, About, a reload, Esc back');
  await page.setViewport({ width: 390, height: 844 });
  await open();
  await press('ArrowDown');
  await press('n');
  await until('the front field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
  await page.keyboard.type('x');
  await press('Escape');
  await sees('Discard this card?');
  await new Promise((r) => setTimeout(r, 400));
  await focusOn('Keep editing');
  step('dialogs and sheets open with focus on a control');

  // Esc in the deck list closes the list, not the sheet under it.
  await page.goto('about:blank');
  await open();
  await press('ArrowDown');
  await press('n');
  await until('the front field has focus', () => document.activeElement?.tagName === 'TEXTAREA');
  await page.focus('[role=dialog] .bk-select');
  await press('Enter');
  await until('the deck list', () => !!document.querySelector('[role=listbox]'));
  await press('Escape');
  await until('the list is closed', () => !document.querySelector('[role=listbox]'));
  await new Promise((r) => setTimeout(r, 600));
  assert.ok(await page.evaluate(() => !!document.querySelector('[role=dialog] .bk-select')), 'the card editor stays open');
  step('Esc closes the deck list and leaves the sheet');

  assert.deepEqual(errors, []);

  await speechSteps({ browser, base, step });
  await soundSteps({ base, step });
} finally {
  await browser?.close();
  server?.close();
  server?.closeAllConnections();
  fs.rmSync(temp, { recursive: true, force: true });
}
