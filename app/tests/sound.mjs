// Sound and video in a real browser: record with Chromium's fake microphone, play, speed, a video, and plain http.
// `just keys` runs it. The files must pass the content security policy of the build.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { unzipSync, zipSync } from 'fflate';
import puppeteer from 'puppeteer-core';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Two seconds of a tone as a WAV file. */
function tone(seconds = 2, rate = 8000) {
  const wav = Buffer.alloc(44 + seconds * rate * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(seconds * rate * 2, 40);
  for (let i = 0; i < seconds * rate; i++) wav.writeInt16LE(Math.round(Math.sin(i / 3) * 8000), 44 + i * 2);
  return wav;
}

/** A deck file with a video on its first card: the legacy fixture, with one more file. */
function videoDeck(dir, video) {
  const zip = unzipSync(fs.readFileSync(path.join(import.meta.dirname, 'fixtures/apkg/basic-legacy.apkg')));
  const file = path.join(dir, 'collection');
  fs.writeFileSync(file, zip['collection.anki21']);
  const db = new DatabaseSync(file);
  // Fields are joined by 0x1f: the mark goes at the end of the last one, the back.
  db.exec("UPDATE notes SET flds = flds || '[sound:clip.mp4]'");
  db.close();
  zip['collection.anki21'] = fs.readFileSync(file);
  zip['0'] = video;
  zip.media = new TextEncoder().encode(JSON.stringify({ 0: 'clip.mp4' }));
  const deck = path.join(dir, 'video.apkg');
  fs.writeFileSync(deck, zipSync(zip));
  return deck;
}

export async function soundSteps({ base, step, shots }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-sound-'));
  const port = new URL(base).port;
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROMIUM || execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim(),
    args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--host-resolver-rules=MAP banki.test 127.0.0.1'],
    userDataDir: path.join(dir, 'profile'),
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !m.location().url?.endsWith('/api/hello')) errors.push(m.text()); });
    const until = async (what, check, ...args) => {
      try {
        await page.waitForFunction(check, { timeout: 10000 }, ...args);
      } catch {
        const at = await page.evaluate(() => `${location.hash}: ${document.body.innerText.slice(0, 300)}`);
        throw new Error(`sound, timed out: ${what} (${at})`);
      }
    };
    const click = async (selector, text = '') => {
      const find = (s, t) => [...document.querySelectorAll(s)].find((e) => !e.closest('.bk-reserve') && e.textContent.includes(t));
      await until(`${selector} ${text}`, `!!(${find})(${JSON.stringify(selector)}, ${JSON.stringify(text)})`);
      // A sheet that is still opening moves.
      await sleep(400);
      await (await page.evaluateHandle(find, selector, text)).click();
    };
    /** The focus must not fall to the sheet's first control, which takes Ctrl+Enter for itself. */
    const focused = (side) => until(`focus in the ${side} field`, (s) => document.activeElement === document.querySelector(`[data-side=${s}] textarea`), side);
    const has = (selector) => until(selector, (s) => !!document.querySelector(s), selector);
    const shoot = async (name) => {
      if (!shots) return;
      await sleep(600);
      await page.screenshot({ path: path.join(shots, `${name}.png`) });
    };

    // Count the sounds that start, with their speed.
    await page.evaluateOnNewDocument(() => {
      window.plays = [];
      window.tracks = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        this.addEventListener('playing', () => window.plays.push([this.tagName, this.playbackRate, this.preservesPitch]), { once: true });
        return play.call(this);
      };
      const get = navigator.mediaDevices?.getUserMedia.bind(navigator.mediaDevices);
      if (get) navigator.mediaDevices.getUserMedia = async (c) => {
        const stream = await get(c);
        window.tracks.push(...stream.getTracks());
        return stream;
      };
    });

    await page.goto(`${base}#/decks`, { waitUntil: 'networkidle0' });
    await click('button', 'new deck');
    await page.keyboard.type('Norsk ord');
    await page.keyboard.press('Enter');
    await has('[role=dialog] textarea');
    await page.type('[data-side=front] textarea', 'huske');
    await page.type('[data-side=back] textarea', 'to remember');

    // Record on the front: the microphone is asked for only now, and let go on Stop.
    assert.equal(await page.evaluate(() => window.tracks.length), 0);
    await click('[aria-label="Add a sound to the front"]');
    await shoot('editor-sound-box');
    await click('[role=dialog] button', 'Record');
    await until('recording', () => document.querySelector('.bk-rec-time')?.textContent.startsWith('0:01'));
    await shoot('editor-recording');
    await click('[role=dialog] button', 'Stop');
    await has('.bk-rec [aria-label^="Play recording"]');
    assert.deepEqual(await page.evaluate(() => window.tracks.map((t) => t.readyState)), ['ended']);
    await shoot('editor-take');
    await click('[role=dialog] button', 'Keep');
    await focused('front');
    await until('the recording in the field', () => /^rec\d+\.m4a$/.test(document.querySelector('[data-side=front] .bk-snd-name')?.textContent ?? ''));

    // Close while it records: the microphone stops at once.
    await click('[aria-label="Add a sound to the back"]');
    await click('[role=dialog] button', 'Record');
    await until('recording again', () => document.querySelector('.bk-rec-time')?.textContent.startsWith('0:01'));
    await page.keyboard.press('Escape');
    await until('the question', () => document.body.innerText.includes('Discard this card?'));
    assert.deepEqual(await page.evaluate(() => window.tracks.map((t) => t.readyState)), ['ended', 'ended']);
    await click('[role=dialog] button', 'Keep editing');
    await click('[role=dialog] button', 'Throw away');
    await until('focus stays in the box', () => document.activeElement?.textContent === 'Record');
    // Cancel while it records, then a file: the focus stays where the keys work.
    await click('[role=dialog] button', 'Record');
    await has('.bk-rec-time');
    await click('[role=dialog] button', 'Cancel');
    await until('focus stays in the box', () => document.activeElement?.textContent === 'Record');

    // Two files on the back.
    for (const name of ['en.wav', 'to.wav']) fs.writeFileSync(path.join(dir, name), tone(1));
    await click('[role=dialog] button', 'Choose a file');
    await (await page.$('[role=dialog] [data-side=back] .bk-rec input[type=file]')).uploadFile(path.join(dir, 'en.wav'), path.join(dir, 'to.wav'));
    await until('two sounds', () => document.querySelectorAll('[data-side=back] .bk-snd').length === 2);
    await focused('back');
    await click('[aria-label="Remove to.wav from the back"]');
    await focused('back');
    // A paste keeps the field, and a drop keeps the focus.
    const give = (how) =>
      page.evaluate((type, bytes) => {
        const area = document.querySelector('[data-side=back] textarea');
        area.focus();
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(bytes)], 'to.wav', { type: 'audio/wav' }));
        const event = type === 'paste' ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true });
        area.dispatchEvent(event);
      }, how, [...tone(1)]);
    for (const how of ['paste', 'drop']) {
      await give(how);
      await until(`a ${how}ed sound`, () => document.querySelectorAll('[data-side=back] .bk-snd').length === 2);
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'TEXTAREA');
      if (how === 'paste') await click('[aria-label="Remove to.wav from the back"]');
    }
    await shoot('editor-sounds');
    await page.keyboard.down('Control');
    await page.keyboard.press('Enter');
    await page.keyboard.up('Control');
    await until('saved', () => !document.querySelector('[role=dialog]'));

    await click('button', 'Study');
    await has('.bk-face [aria-label^="Play rec"]');
    await until('the recording plays by itself', () => window.plays.length === 1);
    await click('.bk-speed');
    await page.keyboard.press('x');
    assert.equal(await page.$eval('.bk-speed-now', (e) => e.textContent), '0.5×');
    // The speed button has focus, so Space would press it.
    await click('.bk-show', 'Show answer');
    await has('.rate');
    await until('both sounds of the back play by themselves, one after the other', () => window.plays.length === 3);
    await has('[aria-label="Pause to.wav"]');
    assert.deepEqual(await page.evaluate(() => window.plays.at(-1)), ['AUDIO', 0.5, true]);
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.bk-speed')].filter((e) => e.checkVisibility({ visibilityProperty: true })).length), 1, 'one speed control');
    await shoot('review-sounds');
    await click('[aria-label="Pause to.wav"]');
    await has('[aria-label="Play to.wav"]');
    await page.keyboard.press('r');
    await until('R plays both again', () => window.plays.length === 5);
    await page.reload({ waitUntil: 'networkidle0' });
    await has('.bk-speed');
    assert.equal(await page.$eval('.bk-speed-now', (e) => e.textContent), '0.5×', 'the speed is remembered');
    step('record with a microphone, keep, choose files, play in order at half speed');

    // A video from a deck file. Record a short one here, so no file is added to the repo.
    const video = await page.evaluate(async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
      const context = canvas.getContext('2d');
      const recorder = new MediaRecorder(canvas.captureStream(25), { mimeType: 'video/mp4' });
      const chunks = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.start();
      for (let i = 0; i < 40; i++) {
        context.fillStyle = i % 2 ? '#1b6f70' : '#f6b93b';
        context.fillRect(0, 0, 320, 180);
        await new Promise((r) => setTimeout(r, 40));
      }
      await new Promise((r) => ((recorder.onstop = r), recorder.stop()));
      return [...new Uint8Array(await new Blob(chunks).arrayBuffer())];
    });
    await page.goto(`${base}#/import`, { waitUntil: 'networkidle0' });
    await (await page.waitForSelector('input[type=file]')).uploadFile(videoDeck(dir, new Uint8Array(video)));
    await click('button', 'Study now');
    await has('.bk-face .bk-word');
    await sleep(500);
    await page.keyboard.press('Space');
    await until('the video has its picture', () => [...document.querySelectorAll('.bk-face video')].some((v) => !v.closest('.bk-reserve') && v.videoWidth === 320));
    await until('the video plays by itself', () => window.plays.at(-1)?.[0] === 'VIDEO');
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('video')].every((v) => v.playsInline)), true, 'in its place');
    await shoot('review-video');
    const played = await page.evaluate(() => window.plays.length);
    await click('.bk-face [aria-label="Play clip.mp4"]');
    await until('the video plays', (n) => window.plays.length === n + 1 && window.plays.at(-1)[0] === 'VIDEO', played);
    step('a video shows as a box and plays in place, at the chosen speed');

    // Plain http has no microphone.
    await page.goto(`http://banki.test:${port}/#/decks`, { waitUntil: 'networkidle0' });
    await click('button', 'new deck');
    await page.keyboard.type('Norsk ord');
    await page.keyboard.press('Enter');
    await click('[aria-label="Add a sound to the front"]');
    await until('why there is no Record', () => document.body.innerText.includes('Recording needs https.'));
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Record')), false);
    await shoot('editor-plain-http');
    step('on plain http the box says why it cannot record');

    // A long file name, saved: the editor stays as wide as the window.
    const long = path.join(dir, `${'the-word-as-a-friend-from-Bergen-says-it-'.repeat(3)}slowly.wav`);
    fs.writeFileSync(long, tone(1));
    await click('[role=dialog] button', 'Choose a file');
    await (await page.$('[role=dialog] [data-side=front] .bk-rec input[type=file]')).uploadFile(long);
    await has('[data-side=front] .bk-snd');
    await page.type('[data-side=front] textarea', 'huske');
    await page.type('[data-side=back] textarea', 'to remember');
    await page.keyboard.down('Control');
    await page.keyboard.press('Enter');
    await page.keyboard.up('Control');
    await until('saved', () => !document.querySelector('[role=dialog]'));
    await click('.bk-cardrow', 'huske');
    await has('[data-side=front] .bk-snd');
    await sleep(600);
    const save = await page.evaluate(() => {
      const r = [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent === 'Save').getBoundingClientRect();
      return { left: r.left, right: r.right, window: innerWidth };
    });
    assert.ok(save.left >= 0 && save.right <= save.window, `Save stands inside the window: ${JSON.stringify(save)}`);
    step('a sound with a long name keeps Save inside the window');

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
