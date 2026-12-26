// Read aloud in a real browser, with a fake `speechSynthesis` and a fake `Audio` that write down what they are told.
// `just keys` runs it. The deck is media.apkg: "hus" (back "house"), "huske" (its back has a sound file), "bok" (back "book").
import assert from 'node:assert/strict';
import path from 'node:path';

const MEDIA = path.join(import.meta.dirname, 'fixtures/apkg/media.apkg');

// `localStorage.voices` picks what the browser has: 'late' (none until `arrive()`), 'remote' (only the server voice),
// else one voice of the device and a server voice that is the default. 'none' is no voice at all.
const FAKE = `(() => {
  const voice = (name, lang, localService, isDefault) => ({ name, voiceURI: name, lang, localService, default: isDefault });
  const all = [voice('Cloud', 'nb-NO', false, true), voice('Cloud English', 'en-GB', false, false), voice('Nora', 'nb-NO', true, false), voice('Ava', 'en-GB', true, false)];
  // about:blank has no storage.
  const mode = location.protocol === 'about:' ? null : localStorage.getItem('voices');
  let voices = mode === 'late' || mode === 'none' ? [] : mode === 'remote' ? all.filter((v) => !v.localService) : all;
  const listeners = new Set();
  window.said = [];
  window.speaking = null;
  window.played = 0;
  window.arrive = () => { voices = all; listeners.forEach((f) => f()); };
  Object.defineProperty(window, 'speechSynthesis', { value: {
    getVoices: () => voices,
    speak: (u) => { window.speaking = u.text; window.said.push((u.voice ? u.voice.name : 'default') + ': ' + u.text); },
    cancel: () => { window.speaking = null; },
    addEventListener: (_, f) => listeners.add(f),
    removeEventListener: (_, f) => listeners.delete(f),
  } });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.Audio = class { addEventListener() {} pause() {} play() { window.played++; return Promise.resolve(); } };
})();`;

export async function speechSteps({ browser, base, step }) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.evaluateOnNewDocument(FAKE);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, check, ...args) => {
    try {
      await page.waitForFunction(check, { timeout: 8000 }, ...args);
    } catch {
      const at = await page.evaluate(() => `${location.hash} said: ${window.said.join(' | ')} speaking: ${window.speaking} played: ${window.played}`);
      throw new Error(`speech, timed out: ${what} (${at})`);
    }
  };
  const press = (key) => page.keyboard.press(key);
  const click = async (selector, text = '') => {
    const find = (s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t));
    await until(`${selector} ${text}`, `!!(${find})(${JSON.stringify(selector)}, ${JSON.stringify(text)})`);
    // A dialog or a list that is still opening moves.
    await sleep(400);
    const found = await page.evaluateHandle(find, selector, text);
    await found.click();
  };
  const said = () => page.evaluate(() => window.said);
  const speaking = () => page.evaluate(() => window.speaking);
  const speaks = (text) => until(`speaking "${text}"`, (t) => window.speaking === t, text);
  const stops = (when) => until(`speech stops ${when}`, () => window.speaking === null);
  const front = (text) => until(`the card "${text}"`, (t) => document.querySelector('.bk-face .bk-word')?.textContent.startsWith(t) && !!document.querySelector('.bk-show'), text);
  const flip = async () => {
    await press('Space');
    await until('rate buttons', () => !!document.querySelector('.rate'));
  };

  let deck = '';
  /** A new page on the deck or its review, with these voices. */
  const load = async (voices, screen = 'review') => {
    await page.evaluate((v) => localStorage.setItem('voices', v), voices);
    await page.goto('about:blank');
    await page.goto(`${base}#/${screen}/${deck}`, { waitUntil: 'networkidle0' });
  };
  const setAuto = async () => {
    await load('', 'deck');
    await click('[aria-label="Deck menu"]');
    await click('[role=menuitem]', 'read aloud');
    await click('[role=dialog] .switch', 'automatically');
    await click('[role=dialog] button', 'Save');
    await until('the dialog closes', () => !document.querySelector('[role=dialog]'));
  };

  await page.goto(`${base}#/import`, { waitUntil: 'networkidle0' });
  await (await page.waitForSelector('input[type=file]')).uploadFile(MEDIA);
  await click('button', 'Study now');
  await until('Review', () => location.hash.startsWith('#/review/'));
  deck = await page.evaluate(() => location.hash.split('/')[2]);
  await load('', 'deck');
  await click('[aria-label="Deck menu"]');
  await click('[role=menuitem]', 'read aloud');
  for (const [side, language] of [[0, 'Norwegian'], [1, 'English']]) {
    await until('the lists', () => document.querySelectorAll('[role=dialog] .bk-select').length === 2);
    await sleep(400);
    await (await page.$$('[role=dialog] .bk-select'))[side].click();
    await click('[role=option]', language);
    await until('the list closes', () => !document.querySelector('[role=listbox]'));
  }
  // It is on at first.
  await click('[role=dialog] .switch', 'automatically');
  await click('[role=dialog] button', 'Save');
  await until('the dialog closes', () => !document.querySelector('[role=dialog]'));

  // With the switch off nothing is said until asked. Then it stops with each thing that takes the card away.
  await load('');
  await front('hus');
  await sleep(500);
  assert.deepEqual(await said(), []);
  await press('s');
  await speaks('hus');
  assert.deepEqual(await said(), ['Nora: hus'], 'the voice of the device, not the default one on a server');
  await press('e');
  await stops('when the editor opens');
  await until('the editor', () => !!document.querySelector('[role=dialog] textarea'));
  await press('Escape');
  await until('the editor closes', () => !document.querySelector('[role=dialog]'));
  // R plays what the card has: here a voice.
  await press('r');
  await speaks('hus');
  await flip();
  await press('4');
  await front('huske');
  await stops('on the next card');
  await press('s');
  await speaks('huske');
  await flip();
  assert.equal(await speaking(), 'huske', 'the flip does not cut the question off');
  await press('r');
  await until('the sound plays', () => window.played === 1);
  await stops('when a card sound plays');
  await press('s');
  await speaks('huske');
  await press('Escape');
  await until('out of Review', () => !location.hash.startsWith('#/review'));
  await stops('on Esc');
  step('read aloud stops for the editor, the next card, a card sound and Esc');

  await setAuto();
  await load('late');
  await front('huske');
  await sleep(500);
  assert.deepEqual(await said(), []);
  assert.equal(await page.$('[aria-label="Read the front aloud"]'), null);
  await page.evaluate(() => window.arrive());
  await speaks('huske');
  await until('the button', () => !!document.querySelector('[aria-label="Read the front aloud"]'));
  assert.deepEqual(await said(), ['Nora: huske']);
  step('voices that arrive late read the card');

  await load('');
  await front('huske');
  await speaks('huske');
  await flip();
  await until('the sound of the answer plays', () => window.played === 1);
  await sleep(500);
  assert.deepEqual(await said(), ['Nora: huske'], 'a side with a sound file is not spoken');
  assert.equal(await page.$('[aria-label="Read the back aloud"]'), null);
  await press('e');
  await until('the editor', () => !!document.querySelector('[role=dialog]'));
  await press('Escape');
  await until('the editor closes', () => !document.querySelector('[role=dialog]'));
  await sleep(500);
  assert.deepEqual([await said(), await page.evaluate(() => window.played)], [['Nora: huske'], 1], 'once each: the editor does not start it again');
  await press('4');
  await front('bok');
  await speaks('bok');
  await flip();
  await speaks('book');
  await sleep(500);
  assert.deepEqual((await said()).slice(1), ['Nora: bok', 'Ava: book']);
  step('automatically: each side once, and a sound file in place of the voice');

  for (const voices of ['remote', 'none']) {
    await load(voices);
    await front('bok');
    await sleep(500);
    await press('s');
    await flip();
    await press('s');
    await sleep(500);
    assert.deepEqual(await said(), [], `${voices}: nothing is ever said`);
    assert.equal(await page.$('[aria-label^="Read the"]'), null);
  }
  step('with only a voice on a server, nothing is ever said');

  // With no voice, a saved language keeps its list, which says why there is no button.
  await load('none', 'deck');
  await click('[aria-label="Deck menu"]');
  await click('[role=menuitem]', 'read aloud');
  await until('the lists', () => document.querySelectorAll('[role=dialog] .bk-select').length === 2);
  await until('why', () => document.querySelector('[role=dialog] .bk-select').textContent.includes('(no voice here)'));
  step('a saved language with no voice says so in its list');

  assert.deepEqual(errors, []);
  await context.close();
}
