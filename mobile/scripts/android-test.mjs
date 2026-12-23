// `just android-test`: drives the release APK on a headless emulator of its own, then stops it. It takes files in
// and out, checks them in the web engine, and shoots every screen in light and dark into shots/android/.
// Run it inside `nix develop .#android`. PORT picks another emulator port.
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("../..", import.meta.url).pathname;
const apk = join(root, "mobile/android/app/build/outputs/apk/release/app-release.apk");
const fixtures = join(root, "app/tests/fixtures/apkg");
const shots = join(root, "shots/android");
const PACKAGE = "org.workshop.banki";
const DATA = `/data/data/${PACKAGE}`;
const port = Number(process.env.PORT ?? 5586);
const serial = `emulator-${port}`;
if (!existsSync(apk)) throw new Error("No APK. Build it first: just android-release x86_64");

const work = mkdtempSync(join(tmpdir(), "banki-android-"));
// An adb server of its own, so the script can stop it and touches nobody else's.
const env = { ...process.env, ANDROID_AVD_HOME: join(work, "avd"), ANDROID_ADB_SERVER_PORT: String(port + 1000), PHONE_DIR: work };
mkdirSync(env.ANDROID_AVD_HOME);
/** `PARTS=sound,large` runs only those parts, and keeps the shots of the others. */
const only = process.env.PARTS?.split(",");
if (!only) rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });

const run = (cmd, args, options = {}) => execFileSync(cmd, args, { env, maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"], ...options });
const adb = (...args) => run("adb", ["-s", serial, ...args]).toString();
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const webStep = (step) => run("npx", ["vitest", "run", "src/engine/phone-files.test.ts"], { cwd: join(root, "app"), env: { ...env, PHONE_STEP: step } });

// The screen, as uiautomator sees it.
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#10;/g, "\n").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
function nodes() {
  let xml = "";
  try {
    xml = adb("exec-out", "uiautomator", "dump", "/dev/tty");
  } catch {
    // No idle moment to read the screen. The caller tries again.
  }
  return [...xml.matchAll(/<node [^>]*?text="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].map((m) => ({
    text: unescape(m[1]).replaceAll("\u00a0", " "),
    desc: unescape(m[2]),
    x: (Number(m[3]) + Number(m[5])) / 2,
    y: (Number(m[4]) + Number(m[6])) / 2,
    top: Number(m[4]),
    bottom: Number(m[6]),
  }));
}
const matches = (node, want) => [node.text, node.desc].some((v) => (want instanceof RegExp ? want.test(v) : v === want));
const find = (want, list = nodes()) => list.find((n) => matches(n, want));

function waitFor(want, ms = 30_000) {
  const end = Date.now() + ms;
  let list = [];
  while (Date.now() < end) {
    list = nodes();
    const node = find(want, list);
    if (node) return node;
    sleep(300);
  }
  screencap(join(shots, "failed.png"));
  throw new Error(`Not on screen: ${want}. There is: ${list.map((n) => n.text || n.desc).filter(Boolean).join(" | ")}`);
}
const tapAt = ({ x, y }) => adb("shell", "input", "tap", String(Math.round(x)), String(Math.round(y)));
const tap = (want) => tapAt(waitFor(want));
/** In view: clear of the system's bar, and of the buttons that stay at the foot of a sheet. */
function inView(want) {
  const list = nodes();
  const node = find(want, list);
  if (!node || node.y >= 2200) return false;
  const foot = Math.min(...list.filter((n) => matches(n, "Cancel") || matches(n, "Save and add another")).map((n) => n.top));
  return matches(node, "Cancel") || matches(node, "Save") || matches(node, "Save and add another") || (node.bottom - node.top > 40 && node.bottom <= foot);
}
/** Scrolls a sheet until `want` is in view. */
function reach(want) {
  for (let i = 0; i < 6 && !inView(want); i++) {
    adb("shell", "input", "swipe", "540", "1900", "540", "900", "300");
    sleep(800);
  }
  return waitFor(want);
}
const back = () => adb("shell", "input", "keyevent", "KEYCODE_BACK");

function screencap(path) {
  writeFileSync(path, run("adb", ["-s", serial, "exec-out", "screencap", "-p"]));
}
const night = (on) => {
  adb("shell", "cmd", "uimode", "night", on ? "yes" : "no");
  sleep(1500);
};
let count = 0;
/** The screen as it is, in light and in dark. */
function shot(name) {
  const file = join(shots, `${String(++count).padStart(2, "0")}-${name}`);
  sleep(1000);
  screencap(`${file}-light.png`);
  night(true);
  screencap(`${file}-dark.png`);
  night(false);
  console.log("shot", name);
}

const push = (from, name) => {
  adb("push", from, `/sdcard/Download/${name}`);
  adb("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", `file:///sdcard/Download/${name}`);
};

/** Go to Downloads in the system's file picker or save dialog. */
function openDownloads() {
  waitFor(/^(Show roots|Recent|Downloads)$/);
  if (!find("Files in Downloads")) {
    tap("Show roots");
    sleep(800);
    // The list of places lies over the files. "Downloads" is one of them.
    tap("Downloads");
    sleep(800);
  }
}

/** In the system's file picker: find the file in Downloads and take it. */
function pick(name) {
  openDownloads();
  // The list may be longer than the screen. A name under the bar at the bottom cannot be tapped: that is Back.
  for (let i = 0; i < 6 && !(find(name)?.y < 2200); i++) {
    adb("shell", "input", "swipe", "540", "1800", "540", "700", "300");
    sleep(800);
  }
  tap(name);
}

/** In the system's save dialog: keep the name and save in Downloads. */
function save() {
  openDownloads();
  tap(/^save$/i);
}

/** Closes the save dialog without saving. Back goes up a folder first, so it may take more than one. */
function closeDialog() {
  waitFor(/^save$/i);
  for (let i = 0; i < 5 && find(/^(Show roots|save)$/i); i++) {
    back();
    sleep(1000);
  }
}

const downloads = () => adb("shell", "ls -1 /sdcard/Download").split("\n").map((n) => n.trim()).filter(Boolean);

/** Remembers what is in Downloads. The function it gives back names the files that came after. */
function watchDownloads() {
  const before = new Set(downloads());
  return () => downloads().filter((n) => !before.has(n));
}

/** The one new file, as a path on the phone. */
function newFile(added, extension) {
  const names = added();
  if (names.length !== 1 || !names[0].endsWith(`.${extension}`)) throw new Error(`Expected one new .${extension} file, got: ${names.join(", ") || "none"}`);
  return `/sdcard/Download/${names[0]}`;
}

const start = () => adb("shell", "am", "start", "-W", "-n", `${PACKAGE}/.MainActivity`);
const stop = () => adb("shell", "am", "force-stop", PACKAGE);
const importFile = (name) => {
  tap("Import");
  tap("Choose a file");
  pick(name);
};
const restoreFile = (name) => {
  tap(/^Backup/);
  tap("Restore from backup");
  pick(name);
  waitFor("This replaces what is here now.");
};

/** "35 left" in the header of Review. */
const cardsLeft = () => Number(waitFor(/^\d+ left$/).text.split(" ")[0]);
/** Two taps as fast as a finger: both in one command on the phone. */
const doubleTap = (want) => {
  const { x, y } = waitFor(want);
  const at = `input tap ${Math.round(x)} ${Math.round(y)}`;
  adb("shell", `${at} & sleep 0.08; ${at}; wait`);
};
const expect = (ok, what) => {
  if (ok) return;
  screencap(join(shots, "failed.png"));
  throw new Error(what);
};
/** The app's sounds that play now, as Android sees them. */
const soundsPlaying = () => {
  const uid = adb("shell", "stat", "-c", "%u", DATA).trim();
  return adb("shell", "dumpsys", "audio").split("\n").filter((l) => l.includes(`u/pid:${uid}/`) && l.includes("state:started")).length;
};
const study = (deck, lands = "Exit") => {
  tap("Decks");
  tap(`Study ${deck}`);
  waitFor(lands);
  sleep(2000);
};

/** Review: pictures, sound, long cards, cards banki cannot show, double taps, Back, Done. */
function reviewSteps() {
  stop();
  adb("shell", "pm", "clear", PACKAGE);
  start();
  waitFor("No decks yet.", 60_000);
  push(join(work, "big-media.apkg"), "big-media.apkg");
  for (const name of ["cannot-show.apkg", "hard.apkg"]) push(join(fixtures, name), name);
  for (const name of ["media.apkg", "cannot-show.apkg", "hard.apkg", "big-media.apkg"]) {
    importFile(name);
    waitFor(/(is|are) in\.$/, 120_000);
    if (name === "cannot-show.apkg") {
      expect(!find("Study now"), "A file with no card banki can show has no Study now.");
      shot("import-result-cannot-show");
    }
    tap("Back to decks");
  }

  // A picture, a sound, and a picture the file did not hold.
  study("Norsk ord");
  const all = cardsLeft();
  shot("review-picture");
  doubleTap("Show answer");
  waitFor("Easy");
  sleep(800);
  expect(cardsLeft() === all && !find("Undo"), "Two taps on Show answer must not rate.");
  doubleTap("Easy");
  waitFor("Show answer");
  sleep(1500);
  expect(cardsLeft() === all - 1, `Two taps on a rating must rate one card: ${all} left, then ${cardsLeft()}.`);
  console.log("a double tap rates one card");
  shot("review-sound");
  tap("Show answer");
  waitFor("Play huske.wav");
  sleep(600);
  expect(soundsPlaying() === 0, "A sound must not start by itself.");
  shot("review-sound-back");
  tap("Play huske.wav");
  sleep(300);
  screencap(join(shots, "sound-played.png"));
  expect(!find(/^banki (can't|couldn't)/), "The sound did not play.");
  tap("Easy");
  waitFor("Show answer");
  sleep(1500);
  shot("review-missing-picture");
  // Android's Back leaves the review, and the deck list has the new counts.
  back();
  waitFor("Study Norsk ord");
  waitFor("1 new");
  console.log("back leaves the review");

  // Done, with another deck to go on with.
  study("Norsk ord");
  tap("Show answer");
  sleep(600);
  tap("Easy");
  waitFor(/is done for today\.$/);
  shot("done");
  waitFor(/^Study .+ next$/);
  back();
  waitFor("Study Norsk ord");

  // A big picture and a long sound come through.
  study("Big files");
  sleep(3000);
  shot("review-big-picture");
  tap("Play big.wav");
  for (let i = 0; i < 20 && soundsPlaying() === 0; i++) sleep(500);
  expect(soundsPlaying() > 0, "The big sound does not play.");
  console.log("a big picture shows and a big sound plays");
  tap("Edit card");
  waitFor("Cancel");
  // Android needs a moment to see a paused sound. The sound is a minute long.
  for (let i = 0; i < 20 && soundsPlaying() > 0; i++) sleep(500);
  expect(soundsPlaying() === 0, "A sound must end when the card editor opens.");
  console.log("the sound stops when the editor opens");
  tap("Cancel");
  tap("Exit");
  waitFor("Study Big files");
  expect(soundsPlaying() === 0, "A sound must end when Review is left.");

  // A deck of cards banki cannot show: none of them comes to review.
  study("Default", "Nothing to review here.");
  shot("done-cannot-show");
  tap("Back to decks");

  // Long cards scroll in the card, wide code and tables sideways.
  study("Hard cards");
  const swipe = (x1, y1, x2, y2) => {
    adb("shell", "input", "swipe", `${x1}`, `${y1}`, `${x2}`, `${y2}`, "300");
    sleep(1000);
  };
  for (let i = 1; i <= 8 && !find(/is done for today\.$/); i++) {
    sleep(1500);
    shot(`hard-${i}-front`);
    tap("Show answer");
    sleep(1500);
    shot(`hard-${i}-back`);
    swipe(540, 1700, 540, 800);
    screencap(join(shots, `hard-${i}-scrolled.png`));
    swipe(900, 1300, 150, 1300);
    screencap(join(shots, `hard-${i}-sideways.png`));
    tap("Easy");
    sleep(800);
  }
  waitFor(/is done for today\.$/);
  shot("done-long");
  tap("Back to decks");

  // The system closes the web view, and the app comes back on a later study day.
  importFile("big-media.apkg");
  waitFor("Big files is already here.");
  tap("Keep both");
  waitFor("Big files (2) is in.");
  tap("Back to decks");
  study("Big files (2)");
  const renderers = () => adb("shell", "ps -A -o PID,NAME | grep sandboxed_process || true").split("\n").map((l) => Number(l.trim().split(" ")[0])).filter(Boolean);
  const before = renderers();
  expect(before.length > 0, "No web view process found.");
  for (const pid of before) adb("shell", "kill", "-9", `${pid}`);
  sleep(4000);
  waitFor("huske");
  screencap(join(shots, "after-web-view-killed.png"));
  console.log("a new web view shows the card");
  adb("shell", "input", "keyevent", "KEYCODE_HOME");
  sleep(1000);
  const tomorrow = Number(adb("shell", "date", "+%s").trim()) + 86_400;
  adb("shell", "settings", "put", "global", "auto_time", "0");
  adb("shell", "date", `@${tomorrow}`);
  start();
  waitFor("huske");
  tap("Show answer");
  sleep(600);
  tap("Easy");
  waitFor(/is done for today\.$/);
  screencap(join(shots, "after-a-day.png"));
  console.log("a rating is saved after a day in the background");
}

/** Picture cards of Anki's image occlusion: the phone shows the boxes on the picture. */
function pictureCardSteps() {
  fresh();
  push(join(fixtures, "image-occlusion.apkg"), "image-occlusion.apkg");
  importFile("image-occlusion.apkg");
  waitFor(/(is|are) in\.$/, 120_000);
  tap("Back to decks");
  study("Default");
  shot("picture-card-front");
  tap("Show answer");
  sleep(1000);
  shot("picture-card-back");
  console.log("a picture card shows its boxes");
}

const key = (...codes) => adb("shell", "input", ...(codes.length > 1 ? ["keycombination", ...codes] : ["keyevent", codes[0]]));
const type = (text) => adb("shell", "input", "text", `'${text.replaceAll(" ", "%s")}'`);
const keyboardUp = () => adb("shell", "dumpsys input_method | grep -c 'mInputShown=true' || true").trim() !== "0";
/** The keyboard may take a moment to come on a busy computer. */
const keyboardComes = () => {
  for (let i = 0; i < 20 && !keyboardUp(); i++) sleep(250);
  return keyboardUp();
};
/** A text box, by its label. The label over it has the same words as text, so only the description counts. */
const box = (label) => {
  waitFor(label);
  const node = nodes().find((n) => n.desc === label);
  if (!node) throw new Error(`No text box "${label}".`);
  return node;
};
/** Puts `text` after what the box holds. */
const fill = (label, text) => {
  tapAt(box(label));
  sleep(500);
  key("KEYCODE_MOVE_END");
  type(text);
  sleep(500);
};
const clear = (label) => {
  tapAt(box(label));
  sleep(500);
  key("KEYCODE_CTRL_LEFT", "KEYCODE_A");
  key("KEYCODE_DEL");
};
const gone = (want) => {
  sleep(1000);
  if (find(want)) throw new Error(`Still on screen: ${want}`);
};
/** A row of the card list, by its front. */
const row = (front) => new RegExp(`^${front}, `);
const seconds = (from) => `${((Date.now() - from) / 1000).toFixed(1)} s`;

/** The list of a deck with 20,000 cards: open it, scroll it, search it. The times include reading the screen. */
function bigList() {
  tap("Decks");
  let from = Date.now();
  tap("Big deck");
  waitFor(row("front 0"));
  console.log("20,000 cards: the list shows after", seconds(from), "(with a screen read)");
  shot("list-big");
  for (let i = 0; i < 12; i++) adb("shell", "input", "swipe", "540", "1900", "540", "300", "80");
  sleep(1500);
  shot("list-big-scrolled");
  if (find(row("front 0"))) throw new Error("The list did not scroll.");
  for (let i = 0; i < 40 && !find("Search cards"); i++) adb("shell", "input", "swipe", "540", "500", "540", "2100", "50");
  tap("Search cards");
  from = Date.now();
  type("front 19999");
  waitFor("1 of 20,000 cards", 120_000);
  console.log("20,000 cards: the first search shows after", seconds(from), "(with typing and screen reads)");
  shot("list-big-search");
  tap("Clear search");
  tap("Search cards");
  from = Date.now();
  type("back 123");
  waitFor("front 1230, back 1230", 120_000);
  console.log("20,000 cards: the next search shows after", seconds(from), "(with typing and screen reads)");
  tap("Clear search");
  back();
  if (!find("Decks")) back();
  tap("Decks");
}

/** The pencil of Review: edit, pause and delete the card under it, then the same at 360 dp with large text. */
function pencilSteps() {
  stop();
  adb("shell", "pm", "clear", PACKAGE);
  start();
  waitFor("No decks yet.", 60_000);
  tap("Start a new deck");
  waitFor("Create");
  sleep(800);
  type("Norsk ord");
  tap("Create");
  waitFor("No cards yet.");
  tap("Add card");
  waitFor("Save and add another");
  sleep(800);
  for (const [front, text, button] of [["huske", "to remember", "Save and add another"], ["kanskje", "maybe", "Save and add another"], ["hus", "house", "Save"]]) {
    fill("Front", front);
    fill("Back", text);
    tap(button);
    sleep(800);
  }
  tap("Study");
  waitFor("Show answer");
  sleep(2000);

  // Before the answer: the question stays up.
  tap("Edit card");
  waitFor("Cancel");
  fill("Back", " or so");
  // The sheet on the keyboard, and the system's bar under it, in both themes.
  shot("review-editor-keyboard");
  tap("Save");
  waitFor("Show answer");
  sleep(1000);
  expect(!find("Good"), "An edit must not show the answer.");
  tap("Show answer");
  waitFor("to remember or so");
  // With the answer shown: it stays, with the new text.
  tap("Edit card");
  waitFor("Cancel");
  shot("review-editor");
  clear("Back");
  type("to keep in mind");
  tap("Save");
  waitFor("to keep in mind");
  waitFor("Good");
  shot("review-edited");
  console.log("an edit in review shows at once");

  // A narrow phone with large text: the header, the toasts and the sheet.
  adb("shell", "wm", "density", "480");
  adb("shell", "settings", "put", "system", "font_scale", "1.5");
  stop();
  start();
  tap("Study Norsk ord");
  waitFor("Show answer", 60_000);
  sleep(2000);
  tap("Show answer");
  sleep(600);
  tap("Good");
  waitFor("Undo");
  sleep(1500);
  shot("review-header-large");
  /** A button at the end of the editor's sheet, which may have to scroll to it. */
  const inSheet = (label) => {
    tap("Edit card");
    waitFor("Cancel");
    sleep(800);
    tapAt(reach(label));
  };
  /** The button of the toast. The header has an Undo too, with no text on it. */
  const toastUndo = () => tapAt(nodes().find((n) => n.text === "Undo"));
  inSheet("Pause card");
  waitFor("Card paused.");
  screencap(join(shots, "review-paused-toast.png"));
  toastUndo();
  waitFor("kanskje");
  for (let left = 3; left > 0; left--) {
    waitFor("Show answer");
    sleep(1000);
    inSheet("Delete card");
    waitFor("Card deleted.");
    sleep(500);
  }
  waitFor(/is done for today\.$/);
  screencap(join(shots, "review-last-deleted.png"));
  toastUndo();
  waitFor("Show answer");
  sleep(2000);
  shot("review-undo-delete");
  adb("shell", "wm", "density", "reset");
  adb("shell", "settings", "put", "system", "font_scale", "1.0");
  console.log("the pencil in review works");
}

/** New decks, the card list, the card editor and the deck menu, on an empty phone. */
function cardsAndDecks() {
  stop();
  adb("shell", "pm", "clear", PACKAGE);
  start();
  waitFor("No decks yet.", 60_000);

  tap("Start a new deck");
  waitFor("Create");
  sleep(800);
  if (!keyboardComes()) throw new Error("The name field of a new deck must have the keyboard.");
  shot("new-deck");
  type("Norsk ord");
  tap("Create");
  waitFor("No cards yet.");
  shot("deck-no-cards");

  tap("Add card");
  waitFor("Save and add another");
  sleep(800);
  if (!keyboardComes()) throw new Error("A new card must have the keyboard.");
  shot("editor-add-keyboard");
  tap("Save");
  waitFor("Write something on the front.");
  shot("editor-empty-fields");
  fill("Front", "huske");
  fill("Back", "to remember");
  if (!keyboardUp()) throw new Error("The keyboard must be up for this check.");
  shot("editor-typed-keyboard");
  // The keyboard is up: a press on a covered button would not arrive.
  tap("Save and add another");
  waitFor("Card saved.");
  screencap(join(shots, "card-saved-toast.png"));
  if (find(/^Write something/)) throw new Error("The next card must not start with an error.");
  fill("Front", "kanskje");
  fill("Back", "maybe");
  tap("Save");
  waitFor(row("huske"));
  waitFor(row("kanskje"));

  tap(row("kanskje"));
  waitFor("Cancel");
  shot("editor-edit");
  fill("Back", " or so");
  tap("Cancel");
  waitFor("Discard your changes?");
  shot("editor-discard");
  tap("Keep editing");
  waitFor("Cancel");
  // Android back asks too, after it closes the keyboard.
  if (keyboardUp()) back();
  back();
  waitFor("Discard your changes?");
  tap("Discard");
  waitFor(row("kanskje"));
  if (!find("kanskje, maybe")) throw new Error("A discarded change must not be saved.");
  tap(row("kanskje"));
  clear("Back");
  type("perhaps");
  tap("Save");
  waitFor("kanskje, perhaps");
  // Back closes the sheet first, then leaves the screen.
  tap(row("kanskje"));
  waitFor("Cancel");
  back();
  waitFor("Add card");
  gone("Cancel");

  tap(row("huske"));
  tap("Pause card");
  waitFor("Paused · 1");
  waitFor("huske, to remember, paused");
  shot("list-paused");
  tap("Paused · 1");
  waitFor("Unpause 1 card");
  gone(row("kanskje"));
  shot("list-paused-filter");
  tap("Unpause 1 card");
  waitFor("1 card unpaused.");
  waitFor(row("kanskje"));
  gone(/^Paused · /);

  tap(row("huske"));
  tapAt(reach("Delete card"));
  waitFor("Card deleted.");
  screencap(join(shots, "card-deleted-toast.png"));
  tap("Undo");
  waitFor(row("huske"));

  tap("Deck menu");
  waitFor("Delete deck");
  shot("deck-menu-all");
  tap("Rename");
  waitFor("Rename deck");
  sleep(800);
  shot("deck-rename-keyboard");
  clear("Name");
  type("Verb");
  tap("Save");
  waitFor(/Verb$/);
  tap("Deck menu");
  tap("Change cover");
  waitFor("Norway");
  shot("deck-cover");
  tap("Peach");
  tap("Norway");
  tap("Save");
  waitFor("🇳🇴  Verb");
  tap("Deck menu");
  tap("New cards a day");
  sleep(800);
  shot("deck-per-day-keyboard");
  clear("New cards a day");
  type("1");
  tap("Save");
  waitFor("2 cards · 1 new");
  tap("Deck menu");
  tap("Delete deck");
  waitFor("Its 2 cards go too.");
  shot("deck-delete");
  tap("Delete");
  waitFor("Deleted Verb.");
  screencap(join(shots, "deck-deleted-toast.png"));
  tap("Undo");
  waitFor("Study Verb");
  shot("decks-one");

  tap("New deck");
  waitFor("Create");
  shot("new-deck-from-list");
  if (keyboardUp()) back();
  back();
  gone("Create");

  importFile("search.apkg");
  waitFor(/(is|are) in\.$/);
  tap("Back to decks");
  tap("Verb (2)");
  waitFor("Search cards");
  // `input text` cannot type "å": take it from a card and paste it.
  for (const letter of ["å", "Å"]) {
    tap(row(`${letter} glede seg til`));
    tapAt(box("Front"));
    sleep(500);
    key("KEYCODE_MOVE_HOME");
    key("KEYCODE_SHIFT_LEFT", "KEYCODE_DPAD_RIGHT");
    key("KEYCODE_COPY");
    tap("Cancel");
    tap("Search cards");
    key("KEYCODE_PASTE");
    // Both cards, the one with "å" and the one with "Å". The keyboard would hide a third row, so it goes first.
    sleep(1000);
    if (keyboardUp()) back();
    gone(row("huske"));
    waitFor(row("å glede seg til"));
    waitFor(row("Å glede seg til"));
    shot(letter === "å" ? "search-aring" : "search-aring-capital");
    tap("Clear search");
    if (keyboardUp()) back();
    waitFor(row("huske"));
  }
  tap("Search cards");
  type("zzz");
  waitFor("No cards match ‘zzz’.");
  shot("search-none");
  tap("Clear search");
  if (keyboardUp()) back();

  // Two cards from one: back to front too.
  tap("Add card");
  fill("Front", "kanskje");
  fill("Back", "maybe");
  // The checkbox is under the keyboard's part of the sheet.
  if (keyboardUp()) back();
  sleep(800);
  tap("Also ask back to front");
  shot("editor-back-to-front");
  tap("Save");
  waitFor("5 cards · 5 new");
  if (keyboardUp()) back();

  // The text beside a picture changes, and the picture stays.
  tap("Decks");
  importFile("media.apkg");
  waitFor(/(is|are) in\.$/);
  tap("Back to decks");
  tap("Norsk ord");
  for (const text of ["hus", "hus a house"]) {
    tap(row(text));
    waitFor("Picture");
    shot(text === "hus" ? "editor-picture" : "editor-picture-saved");
    if (text === "hus") {
      fill("Front", " a house");
      tap("Save");
    } else tap("Cancel");
    waitFor(row("hus a house"));
  }
  tap("Decks");

  // A large system font.
  adb("shell", "settings", "put", "system", "font_scale", "1.5");
  stop();
  start();
  waitFor("Study Verb", 60_000);
  shot("large-decks");
  tap("Verb (2)");
  waitFor(row("å glede seg til"));
  shot("large-list");
  tap(row("å glede seg til"));
  waitFor("Save");
  shot("large-editor");
  tapAt(box("Front"));
  sleep(1500);
  shot("large-editor-keyboard");
  if (keyboardUp()) back();
  back();
  tap("Deck menu");
  tap("Change cover");
  shot("large-cover");
  back();
  adb("shell", "settings", "put", "system", "font_scale", "1.0");
  console.log("cards and decks work");
}

/** A finger held still. */
const hold = (want) => {
  const { x, y } = waitFor(want);
  adb("shell", "input", "swipe", `${Math.round(x)}`, `${Math.round(y)}`, `${Math.round(x)}`, `${Math.round(y)}`, "900");
};
const sql = (text) => adb("shell", `sqlite3 ${DATA}/files/SQLite/banki.db "${text}"`).trim();

/** Search in every deck, a long press, sub-decks and moving, the backup dot after ratings and study ahead. */
function searchSelectAndStudy() {
  // A keyboard that is still coming moves the sheet, and the tap lands on its space bar.
  const create = () => {
    tap("Create");
    sleep(1500);
    if (find("Create")) tap("Create");
  };
  stop();
  adb("shell", "pm", "clear", PACKAGE);
  start();
  waitFor("No decks yet.", 60_000);
  tap("Start a new deck");
  waitFor("Create");
  keyboardComes();
  sleep(800);
  type("Norsk ord");
  create();
  tap("Add card");
  waitFor("Save and add another");
  keyboardComes();
  sleep(800);
  for (const [front, text, button] of [["huske", "to remember", "Save and add another"], ["kanskje", "maybe", "Save and add another"], ["hus", "house", "Save"]]) {
    fill("Front", front);
    fill("Back", text);
    tap(button);
    sleep(800);
  }

  // Search in every deck.
  // The next words must not join the old ones: wait until the field is empty, and tap again if a tap was lost.
  const clearSearch = () => {
    for (let i = 0; i < 3 && find("Clear search"); i++) {
      tap("Clear search");
      sleep(1500);
    }
    gone("Clear search");
  };
  waitFor("Hold a card to select it.");
  tap("Decks");
  tapAt(box("Find a card or a deck"));
  type("hus");
  waitFor("Cards");
  waitFor("hus, house, Norsk ord");
  waitFor("huske, to remember, Norsk ord");
  shot("search-every-deck");
  clearSearch();
  type("norsk");
  waitFor("Go to a deck");
  shot("search-go-to-deck");
  clearSearch();
  type("zzz");
  waitFor("Nothing found.");
  shot("search-every-deck-none");
  clearSearch();
  type("kanskje");
  tap("kanskje, maybe, Norsk ord");
  waitFor("Cancel");
  tap("Cancel");
  waitFor("kanskje, maybe, Norsk ord");
  if (keyboardUp()) back();
  back();
  waitFor("Study Norsk ord");
  console.log("search in every deck works, and back clears it");

  // Select with a long press.
  tap("Norsk ord");
  hold(row("huske"));
  waitFor("1 selected");
  gone("Hold a card to select it.");
  shot("selecting-one");
  tap(row("kanskje"));
  waitFor("2 selected");
  back();
  waitFor("Add card");
  gone("2 selected");
  hold(row("huske"));
  tap("Select all 3");
  waitFor("3 selected");
  shot("selecting-all");
  tap("Pause");
  waitFor("3 cards paused.");
  waitFor("Paused · 3");
  tap("Undo");
  gone(/^Paused · /);
  hold(row("huske"));
  tap("Delete");
  waitFor("1 card deleted.");
  gone(row("huske"));
  tap("Undo");
  waitFor(row("huske"));
  console.log("select, pause, delete and undo work");

  // A sub-deck, a move of cards, and a move of the deck.
  tap("Deck menu");
  tap("New sub-deck");
  waitFor("Create");
  keyboardComes();
  sleep(800);
  type("Verb");
  create();
  waitFor("Made Verb in Norsk ord.");
  waitFor("No cards yet.");
  shot("sub-deck-made");
  back();
  hold(row("huske"));
  tap("Move");
  waitFor("Move 1 card");
  shot("move-cards-sheet");
  tap("Norsk ord › Verb");
  waitFor("Card moved to Verb.");
  tap("Undo");
  sleep(800);
  hold(row("huske"));
  tap("Move");
  tap("Norsk ord › Verb");
  waitFor("Card moved to Verb.");
  tap(row("kanskje"));
  tap("Deck, Norsk ord");
  waitFor("Deck");
  shot("editor-deck-list");
  tap("Norsk ord › Verb");
  waitFor("Cancel");
  shot("editor-deck-field");
  tap("Save");
  waitFor("Card moved to Verb.");
  // The toast lies over the way back to Decks: use Android's.
  back();
  tap("Sub-decks of Norsk ord");
  sleep(500);
  if (!find("Verb")) tap("Sub-decks of Norsk ord");
  tap("Verb");
  tap("Deck menu");
  tap("Move deck");
  waitFor("Top level");
  shot("move-deck-sheet");
  tap("Top level");
  waitFor("Moved Verb to the top.");
  tap("Undo");
  sleep(1000);
  back();
  waitFor("Sub-decks of Norsk ord");
  console.log("sub-decks and moving work");

  // The dot on Backup comes back after 200 ratings.
  study("Norsk ord");
  tap("Show answer");
  sleep(600);
  tap("Good");
  sleep(1500);
  tap("Exit");
  const saved = watchDownloads();
  tap(/^Backup/);
  tap("Back up everything");
  save();
  waitFor("Backup saved.");
  for (const n of saved()) adb("shell", `rm '/sdcard/Download/${n}'`);
  gone("Backup, not saved yet");
  const rate = (count) => {
    stop();
    sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count}) INSERT INTO review (card_id, reviewed_at, rating, kind, duration_ms, before) SELECT card_id, CAST(strftime('%s','now') AS INTEGER) * 1000, rating, kind, duration_ms, before FROM (SELECT * FROM review WHERE before IS NOT NULL LIMIT 1), n`);
    start();
    waitFor("Study Norsk ord", 60_000);
    sleep(2000);
  };
  rate(199);
  if (find("Backup, not saved yet")) throw new Error("199 ratings must not bring the dot.");
  rate(1);
  waitFor("Backup, not saved yet");
  tap(/^Backup/);
  waitFor("Changes since your last backup.");
  shot("backup-after-200-ratings");
  back();
  console.log("the dot comes back after 200 ratings");

  // Study ahead: rate every card, then go to the day before they are due.
  study("Norsk ord");
  // The smallest: a card with a shorter interval than the others would be due, not tomorrow's.
  let days = Infinity;
  for (let i = 0; i < 6 && !find(/is done for today\.$/); i++) {
    tap("Show answer");
    const easy = waitFor("Easy");
    const under = nodes().filter((n) => /^\d+d$/.test(n.text) && Math.abs(n.x - easy.x) < 100);
    if (under.length) days = Math.min(days, Number.parseInt(under[0].text, 10));
    tapAt(easy);
    sleep(1500);
  }
  waitFor(/is done for today\.$/);
  expect(days > 1 && days < Infinity, `No Easy interval in days: ${days}`);
  tap("Back to decks");
  const later = Number(adb("shell", "date", "+%s").trim()) + (days - 1) * 86_400;
  adb("shell", "settings", "put", "global", "auto_time", "0");
  adb("shell", "date", `@${later}`);
  stop();
  start();
  tap("Study Norsk ord");
  waitFor(/is done for today\.$/);
  waitFor(/^Review tomorrow's cards?$/);
  shot("done-study-ahead");
  tap(/^Review tomorrow's cards?$/);
  waitFor("Show answer");
  tap("Show answer");
  sleep(600);
  tap("Good");
  sleep(1500);
  adb("shell", "settings", "put", "global", "auto_time", "1");
  console.log("study ahead works");
}

/** Pictures in the card editor: from the photo library and the camera, made smaller, and taken off again. */
function pictureSteps() {
  stop();
  adb("shell", "pm", "clear", PACKAGE);
  start();
  waitFor("No decks yet.", 60_000);
  tap("Start a new deck");
  waitFor("Create");
  keyboardComes();
  sleep(800);
  type("Norsk ord");
  tap("Create");
  tap("Add card");
  waitFor("Save and add another");
  keyboardComes();
  sleep(800);
  // Newest first in the picker.
  adb("shell", "mkdir", "-p", "/sdcard/Pictures");
  adb("push", join(work, "big-photo.png"), "/sdcard/Pictures/big-photo.png");
  adb("shell", "touch", "/sdcard/Pictures/big-photo.png");
  adb("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file:///sdcard/Pictures/big-photo.png");
  sleep(2000);
  const media = () => sql("SELECT name FROM media ORDER BY rowid").split("\n").filter(Boolean);
  // The keyboard comes back after the picker, and moves the buttons under a finger.
  const putKeyboardAway = () => {
    sleep(1500);
    if (keyboardUp()) back();
    sleep(800);
  };
  const choose = (side) => {
    tap(`Add a picture to the ${side}`);
    tapAt(waitFor(/^Photo taken on /));
    tap("Add (1)");
  };
  choose("front");
  waitFor("Remove picture 1 from the front", 60_000);
  shot("editor-picture-added");
  // Nothing is stored before the save: a cancel leaves nothing.
  expect(media().length === 0, "A picture must not be stored before Save.");
  putKeyboardAway();
  tap("Cancel");
  tap("Discard");
  expect(media().length === 0, "A discarded picture must not be stored.");
  console.log("a cancel stores no picture");

  tap("Add card");
  waitFor("Save and add another");
  keyboardComes();
  sleep(800);
  fill("Front", "hus");
  fill("Back", "house");
  if (keyboardUp()) back();
  choose("front");
  waitFor("Remove picture 1 from the front", 60_000);
  // The camera is asked for on the press, not before.
  tap("Take a picture for the back");
  tap(/^Don.t allow$/i);
  waitFor("Allow banki to use the camera in the phone's settings.");
  shot("camera-not-allowed");
  sleep(9000);
  tap("Take a picture for the back");
  tap(/^While using the app$/i);
  tap("Shutter");
  tap("Done");
  waitFor("Remove picture 1 from the back", 60_000);
  shot("editor-pictures-both");
  putKeyboardAway();
  tap("Save");
  waitFor(row("hus"));
  const stored = media();
  expect(stored.length === 2 && stored.every((n) => /^paste-[0-9a-f]{40}\.jpg$/.test(n)), `Two JPEG pictures expected: ${stored}`);
  const bytes = Number(sql(`SELECT MAX(length(bytes)) FROM media`));
  expect(bytes < 1_000_000 * 3, `The big picture was not made smaller: ${bytes} bytes.`);
  console.log("pictures from the library and the camera are stored:", stored.join(", "));

  tap(row("hus"));
  waitFor("Cancel");
  tap("Remove picture 1 from the back");
  gone("Remove picture 1 from the back");
  putKeyboardAway();
  tap("Save");
  waitFor(row("hus"));
  expect(!sql("SELECT fields FROM note").includes(`house<br>`), "The picture is still on the back.");
  tap("Study");
  waitFor("Show answer");
  sleep(3000);
  shot("review-own-picture");
  tap("Exit");
  console.log("pictures work");
}

/** An empty phone, with the app open. */
function fresh(ms = 60_000) {
  stop();
  adb("shell", "pm", "clear", PACKAGE);
  start();
  waitFor("No decks yet.", ms);
}

/** Progress, Settings, the filters and Study these, the order of new cards, Undo import and the selection bar. */
function screenSteps() {
  fresh();
  // Slow, so the list does not fly past what we look for.
  const swipeUp = () => {
    adb("shell", "input", "swipe", "540", "1700", "540", "1000", "1000");
    sleep(800);
  };
  /** Scrolls down until `want` is over the tab bar. */
  const reach = (want) => {
    for (let i = 0; i < 10 && !(find(want)?.y < 1900); i++) swipeUp();
    return waitFor(want);
  };
  push(join(fixtures, "basic-new.apkg"), "basic-new.apkg");

  // The result of an import has the house, and can be undone.
  importFile("basic-new.apkg");
  waitFor(/is in\.$/, 120_000);
  waitFor("Undo import");
  shot("screens-import-result");
  tap("Undo import");
  waitFor("Import removed.");
  waitFor("No decks yet.");
  console.log("an import can be undone");
  tap("Progress");
  waitFor("No cards yet.");
  shot("screens-progress-empty");
  importFile("basic-new.apkg");
  waitFor(/is in\.$/, 120_000);
  tap("Study now");
  waitFor("Show answer");
  sleep(1500);
  tap("Show answer");
  sleep(600);
  tap("Good");
  sleep(1000);
  tap("Exit");

  tap("Progress");
  waitFor("How well you remember");
  shot("screens-progress");
  reach("Where your cards are");
  swipeUp();
  shot("screens-progress-more");
  reach("Time a day");
  swipeUp();
  swipeUp();
  shot("screens-progress-end");
  tap("Decks");
  tap("Norsk ord");
  tap("Deck menu");
  tap("Progress");
  waitFor("Back to Norsk ord");
  tap("Deck: Norsk ord");
  waitFor("All decks");
  shot("screens-progress-decks");
  tap("All decks");
  waitFor("Deck: All decks");
  console.log("progress of one deck and of all");

  // Settings. A theme of its own stays after a restart.
  tap("Settings");
  reach("Day starts at, 4 am");
  shot("screens-settings");
  tap("Dark");
  sleep(1500);
  screencap(join(shots, "screens-theme-dark.png"));
  stop();
  start();
  waitFor("Study Norsk ord", 60_000);
  sleep(1500);
  screencap(join(shots, "screens-theme-dark-restart.png"));
  tap("Settings");
  tap("Light");
  sleep(1000);
  night(true);
  screencap(join(shots, "screens-theme-light-on-a-dark-phone.png"));
  night(false);
  tap("System");
  tap("95%");
  tap("Day starts at, 4 am");
  waitFor("Midnight");
  shot("screens-day-starts");
  tap("2 am");
  reach("Day starts at, 2 am");
  reach("Play sound automatically");
  tap("Play sound automatically");
  reach("About banki");
  shot("screens-settings-end");
  tap("Decks");
  tap("Settings");
  reach("Day starts at, 2 am");
  console.log("settings are saved");

  // Star and tag from the selection, then the filters.
  tap("Decks");
  tap("Norsk ord");
  waitFor("Add card");
  hold(row("huske"));
  waitFor("Start again");
  shot("screens-selection");
  tap("Star");
  waitFor("Card starred.");
  waitFor("Starred · 1");
  hold(row("huske"));
  tap("Tags");
  waitFor("Add tags");
  fill("Add tags", "verb norsk::a1");
  shot("screens-tags-sheet");
  tap("Add");
  waitFor("Tags added to 1 card.");
  sleep(4000);
  tap("Starred · 1");
  waitFor("Study these · 1");
  waitFor("1 of 5 cards");
  shot("screens-filtered");
  tap("Tags");
  waitFor(/^norsk › a1, /);
  shot("screens-tags-list");
  tap(/^verb, /);
  waitFor("Clear tag verb");
  shot("screens-filtered-tag");
  tap("Study these · 1");
  waitFor("Show answer");
  sleep(1500);
  tap("Show answer");
  sleep(600);
  tap("Good");
  waitFor("That's all of them.");
  shot("screens-done-these");
  tap("Back to deck");
  waitFor("Clear tag verb");
  console.log("the filters and Study these work");
  tap("Clear tag verb");
  tap("Starred · 1");

  // Start again, with Undo.
  hold(row("huske"));
  tap("Start again");
  waitFor("1 card starts again.");
  shot("screens-start-again");
  tap("Undo");
  sleep(1500);
  console.log("start again and its undo work");

  // The order of new cards.
  tap("Deck menu");
  tap("New cards a day");
  waitFor("Order of new cards");
  sleep(800);
  tap("Mixed");
  shot("screens-order");
  tap("Save");
  sleep(1000);
  tap("Deck menu");
  tap("New cards a day");
  waitFor("Mixed");
  tap("Cancel");

  // Large text.
  adb("shell", "wm", "density", "480");
  adb("shell", "settings", "put", "system", "font_scale", "1.5");
  stop();
  start();
  waitFor("Study Norsk ord", 60_000);
  shot("large-tabs");
  tap("Progress");
  waitFor("How well you remember");
  shot("large-progress");
  swipeUp();
  swipeUp();
  shot("large-progress-more");
  tap("Settings");
  waitFor("Theme");
  shot("large-settings");
  swipeUp();
  shot("large-settings-more");
  swipeUp();
  swipeUp();
  shot("large-settings-end");
  tap("Decks");
  tap("Norsk ord");
  reach("Starred · 1");
  shot("large-filters");
  reach(row("huske"));
  hold(row("huske"));
  waitFor("1 selected");
  shot("large-selection");
  adb("shell", "wm", "density", "reset");
  adb("shell", "settings", "put", "system", "font_scale", "1.0");
}

/** Sound and video on a card: play, pause, the speed, and a video box that plays. */
function soundSteps() {
  // A still screen gives a video of one frame, which is over at once: move something while it records.
  adb("shell", "screenrecord --time-limit 12 --size 480x1064 --bit-rate 1000000 /sdcard/clip.mp4 & for i in 1 2 3 4 5 6 7 8 9 10; do cmd statusbar expand-notifications; sleep 0.6; cmd statusbar collapse; sleep 0.6; done; wait");
  adb("pull", "/sdcard/clip.mp4", join(work, "clip.mp4"));
  webStep("video");
  push(join(work, "sound-video.apkg"), "sound-video.apkg");
  fresh();
  importFile("sound-video.apkg");
  waitFor(/(is|are) in\.$/, 120_000);
  tap("Study now");
  waitFor("Play long.wav");
  sleep(3000);
  shot("sound-and-video");
  expect(soundsPlaying() === 0, "A sound must not start by itself.");
  tap("Play long.wav");
  waitFor("Pause long.wav");
  for (let i = 0; i < 20 && soundsPlaying() === 0; i++) sleep(500);
  expect(soundsPlaying() > 0, "The sound does not play.");
  tap("Pause long.wav");
  waitFor("Play long.wav");
  for (let i = 0; i < 20 && soundsPlaying() > 0; i++) sleep(500);
  expect(soundsPlaying() === 0, "Pause does not stop the sound.");
  console.log("a sound plays and pauses");
  tap("Speed 1. Change to 0.75");
  tap("Speed 0.75. Change to 0.5");
  tap("Speed 0.5. Change to 1");
  waitFor("Speed 1. Change to 0.75");
  console.log("the speed button goes round");
  tap("Play clip.mp4");
  waitFor("Pause clip.mp4", 10_000);
  screencap(join(shots, "video-playing.png"));
  expect(!find(/^banki (can't|couldn't)/), "The video did not play.");
  console.log("a video shows and plays");
  // The editor shows each sound as a box with its name, and can take it off.
  tap("Edit card");
  waitFor("Remove long.wav from the front");
  waitFor("Remove clip.mp4 from the front");
  sleep(800);
  shot("editor-sounds");
  tap("Cancel");
  tap("Exit");
}

/** The new screens on a narrow phone with large text. Only shots, and that each control can be reached. */
function largeSteps() {
  fresh();
  tap("Start a new deck");
  waitFor("Create");
  keyboardComes();
  sleep(800);
  type("Norsk ord");
  tap("Create");
  sleep(1500);
  if (find("Create")) tap("Create");
  tap("Add card");
  waitFor("Save and add another");
  keyboardComes();
  sleep(800);
  fill("Front", "huske");
  fill("Back", "to remember");
  tap("Save and add another");
  sleep(800);
  fill("Front", "kanskje");
  fill("Back", "maybe");
  tap("Save and add another");
  sleep(800);
  if (keyboardUp()) back();
  sleep(500);
  back();
  adb("shell", "wm", "density", "480");
  adb("shell", "settings", "put", "system", "font_scale", "1.5");
  stop();
  start();
  waitFor("Study Norsk ord", 60_000);
  tapAt(box("Find a card or a deck"));
  type("hus");
  waitFor("huske, to remember, Norsk ord");
  shot("large-search");
  stop();
  start();
  tap("Norsk ord");
  waitFor("Add card");
  sleep(800);
  shot("large-deck-hint");
  const reach = (want) => {
    for (let i = 0; i < 5 && !(find(want)?.y < 1900); i++) {
      adb("shell", "input", "swipe", "540", "1700", "540", "900", "300");
      sleep(800);
    }
    return waitFor(want);
  };
  reach(row("huske"));
  hold(row("huske"));
  waitFor("1 selected");
  shot("large-selecting");
  tap("Move");
  waitFor("Move 1 card");
  shot("large-move-sheet");
  back();
  sleep(800);
  if (find("1 selected")) back();
  sleep(800);
  tap(reach(row("huske")).desc);
  waitFor("Cancel");
  sleep(1000);
  shot("large-editor");
  console.log("the new screens show with large text");
  adb("shell", "wm", "density", "reset");
  adb("shell", "settings", "put", "system", "font_scale", "1.0");
}

/** Type the answer, the star, tags, blanks, a picture with hidden parts and card history. */
function paritySteps() {
  fresh();
  tap("Start a new deck");
  waitFor("Create");
  keyboardComes();
  sleep(800);
  type("Norsk ord");
  tap("Create");
  sleep(1500);
  if (find("Create")) tap("Create");
  waitFor("No cards yet.");
  const addCard = () => {
    tap("Add card");
    waitFor("Save and add another");
    keyboardComes();
    sleep(800);
  };
  const putAway = () => {
    sleep(800);
    if (keyboardUp()) back();
    sleep(800);
  };
  addCard();
  fill("Front", "to remember");
  fill("Back", "huske");
  putAway();
  tap("Save");
  waitFor(row("to remember"));
  addCard();
  fill("Front", "house");
  fill("Back", "hus");
  putAway();
  tap("Save");
  waitFor(row("house"));
  // The toast lies over the button of the deck menu.
  sleep(4500);

  tap("Deck menu");
  tap("Type the answer");
  waitFor("Play sound automatically");
  // The title has the same words as the switch. Only the switch has them as its description.
  tapAt(box("Type the answer"));
  sleep(600);
  shot("type-dialog");
  tap("Save");
  waitFor("Add card");

  tap("Study");
  waitFor("Your answer");
  sleep(2000);
  shot("type-front");
  tapAt(box("Your answer"));
  keyboardComes();
  sleep(1500);
  shot("type-keyboard");
  type("husk");
  tap("Show answer");
  waitFor("Good");
  sleep(800);
  shot("type-wrong");
  tap("Star");
  waitFor("Card starred.");
  shot("type-starred");
  sleep(9000);
  tap("Good");
  waitFor("Your answer");
  tapAt(box("Your answer"));
  keyboardComes();
  type("hus");
  key("KEYCODE_ENTER");
  waitFor("Good");
  sleep(800);
  shot("type-right");
  tap("Good");
  sleep(1000);
  tap("Exit");

  // A list shows the blank with its hint.
  const oslo = /is the capital of Norway\./;
  // Blanks: select "Oslo" with the keys, then Hide this.
  waitFor("Add card");
  addCard();
  fill("Front", "Oslo is the capital of Norway.");
  key("KEYCODE_MOVE_HOME");
  for (let i = 0; i < 4; i++) key("KEYCODE_SHIFT_LEFT", "KEYCODE_DPAD_RIGHT");
  sleep(800);
  tap("Hide this");
  waitFor("Remove blank 1: Oslo");
  fill("Hint for blank 1", "city");
  putAway();
  fill("Tags", "city");
  putAway();
  shot("editor-blank");
  tapAt(reach("Save"));
  waitFor("1 card saved.");
  waitFor(oslo);
  tap(oslo);
  waitFor("Remove blank 1: Oslo");
  shot("editor-blank-edit");
  tapAt(reach("Cancel"));
  tap("Study");
  waitFor("Show answer");
  sleep(2000);
  shot("cloze-front");
  tap("Show answer");
  sleep(1500);
  shot("cloze-back");
  tap("Good");
  sleep(1000);
  tap("Exit");

  // History and Start again on the card that was rated.
  tap(row("house"));
  waitFor("Cancel");
  tapAt(reach("History"));
  tapAt(reach("Start this card again"));
  waitFor("Card starts again.");
  // One picture only: the toast is gone before a second theme is shot.
  screencap(join(shots, "start-again-toast.png"));
  tap("Undo");
  waitFor("Deck menu");

  tap(row("house"));
  waitFor("Cancel");
  tapAt(reach("History"));
  reach("Start this card again");
  shot("editor-history");
  back();
  waitFor("Add card");

  // A picture with hidden parts.
  adb("shell", "mkdir", "-p", "/sdcard/Pictures");
  adb("push", join(work, "big-photo.png"), "/sdcard/Pictures/big-photo.png");
  adb("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file:///sdcard/Pictures/big-photo.png");
  sleep(2000);
  addCard();
  putAway();
  tapAt(reach("Hide parts of a picture"));
  tap("Choose a picture");
  tapAt(waitFor(/^Photo taken on /));
  tap("Add (1)");
  waitFor("Add box", 60_000);
  const picture = waitFor("Boxes on the picture");
  const drag = (x1, y1, x2, y2) => adb("shell", "input", "swipe", `${Math.round(x1)}`, `${Math.round(y1)}`, `${Math.round(x2)}`, `${Math.round(y2)}`, "600");
  drag(picture.x - 250, picture.y - 150, picture.x - 50, picture.y - 50);
  waitFor("Box 1");
  drag(picture.x + 50, picture.y + 20, picture.x + 250, picture.y + 120);
  waitFor("Box 2");
  // A drag on a box moves it, and the sheet does not scroll.
  const before = waitFor("Box 2");
  drag(before.x, before.y, before.x, before.y - 120);
  sleep(800);
  const after = waitFor("Box 2");
  expect(before.y - after.y > 60, `The box did not move: ${before.y} to ${after.y}.`);
  shot("occlusion-editor");
  tapAt(reach("Save"));
  waitFor("2 cards saved.");
  tap("Study");
  waitFor("Show answer");
  sleep(2000);
  for (let i = 0; i < 4 && !find(/^Box 1 of 2/); i++) {
    tap("Show answer");
    sleep(600);
    tap("Easy");
    sleep(1500);
  }
  shot("occlusion-front");
  tap("Edit card");
  waitFor("Add box");
  sleep(1500);
  shot("occlusion-edit");
  tapAt(reach("Cancel"));
  tap("Exit");

  // Large text.
  adb("shell", "wm", "density", "480");
  adb("shell", "settings", "put", "system", "font_scale", "1.5");
  stop();
  start();
  tap("Progress");
  waitFor("How well you remember", 60_000);
  reach(/of study in the last 30 days\.$/);
  shot("large-progress");
  tap("Decks");
  tap("Norsk ord");
  waitFor("Add card", 60_000);
  sleep(1000);
  tap("Add card");
  keyboardComes();
  sleep(1500);
  shot("large-add-keyboard");
  back();
  sleep(800);
  back();
  waitFor("Deck menu");
  tap("Deck menu");
  tap("Type the answer");
  waitFor("Play sound automatically");
  shot("large-type-dialog");
  back();
  sleep(800);
  tapAt(reach(oslo));
  waitFor("Cancel");
  sleep(800);
  shot("large-editor-blank");
  reach("Remove blank 1: Oslo");
  shot("large-blanks");
  reach("Delete card");
  shot("large-card-actions");
  back();
  sleep(800);
  // The list is scrolled, so the deck's Study button is gone: study from Decks.
  study("Norsk ord", "Show answer");
  // Only some cards ask for a typed answer: go on to one that does.
  for (let i = 0; i < 4 && !find("Your answer"); i++) {
    tap("Show answer");
    sleep(600);
    tap("Easy");
    sleep(1500);
  }
  {
    tapAt(box("Your answer"));
    keyboardComes();
    sleep(1500);
    type("hux");
    shot("large-type-keyboard");
    tap("Show answer");
    waitFor("Good");
    sleep(800);
    shot("large-type-wrong");
  }
  adb("shell", "wm", "density", "reset");
  adb("shell", "settings", "put", "system", "font_scale", "1.0");
  console.log("parity works");
}

const failures = [];
/** One part of the test. It starts from an empty phone, and a failure does not stop the parts after it. */
function part(name, steps) {
  if (only && !only.includes(name)) return;
  console.log("part", name);
  try {
    steps();
    console.log("part passed:", name);
  } catch (error) {
    failures.push(`${name}: ${error.message.slice(0, 900)}`);
    console.log("PART FAILED:", failures.at(-1));
    try {
      screencap(join(shots, `failed-${name}.png`));
      // What a part that stopped halfway may have left behind.
      adb("shell", "wm", "density", "reset");
      adb("shell", "settings", "put", "system", "font_scale", "1.0");
      adb("shell", "settings", "put", "global", "auto_time", "1");
      night(false);
      adb("shell", "input", "keyevent", "KEYCODE_HOME");
    } catch (e) {
      console.log("could not tidy the phone:", e.message.slice(0, 300));
    }
  }
}

let emulator;
let stopped = false;
function cleanUp() {
  if (stopped) return;
  stopped = true;
  if (emulator) {
    try {
      adb("emu", "kill");
    } catch {
      // It never came up. The kill below ends the process.
    }
    sleep(3000);
    try {
      process.kill(-emulator.pid, "SIGKILL");
    } catch {
      // Gone already.
    }
  }
  try {
    run("adb", ["kill-server"]);
  } catch {
    // Not running.
  }
  rmSync(work, { recursive: true, force: true });
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => (cleanUp(), process.exit(1)));

try {
  console.log("making fixtures");
  webStep("fixtures");

  await new Promise((free, taken) => {
    const probe = createServer().once("error", () => taken(new Error(`Port ${port} is in use. Set PORT to another even number.`)));
    probe.listen(port, "127.0.0.1", () => probe.close(free));
  });
  run("avdmanager", ["create", "avd", "-n", "banki", "-k", "system-images;android-36;default;x86_64", "-d", "pixel_6"], { input: "no\n" });
  emulator = spawn("emulator", ["-avd", "banki", "-port", String(port), "-no-window", "-no-audio", "-no-snapshot", "-no-boot-anim", "-gpu", "swiftshader_indirect"], { env, stdio: "ignore", detached: true });
  console.log("booting", serial);
  adb("wait-for-device");
  for (let i = 0; adb("shell", "getprop", "sys.boot_completed").trim() !== "1"; i++) {
    if (i > 300) throw new Error("The emulator did not boot.");
    sleep(1000);
  }
  // Right after the boot, adbd can close the connection here.
  for (let i = 0; ; i++) {
    try {
      adb("root");
      break;
    } catch (error) {
      if (i > 4) throw error;
      sleep(2000);
      adb("wait-for-device");
    }
  }
  adb("wait-for-device");
  for (const scale of ["window_animation_scale", "transition_animation_scale", "animator_duration_scale"]) adb("shell", "settings", "put", "global", scale, "0");
  night(false);
  // The emulator says it has a hard keyboard, so it would draw no keyboard over the app. A phone draws one.
  adb("shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "1");
  adb("install", "-r", apk);
  for (const name of ["basic-new.apkg", "subdecks.apkg", "media.apkg", "not-a-deck.txt"]) push(join(fixtures, name), name);
  push(join(work, "search.apkg"), "search.apkg");
  push(join(work, "big.apkg"), "big.apkg");

  part("start", () => {
    fresh(90_000);
    shot("decks-empty");
    tap("Settings");
    tapAt(reach("About banki"));
    waitFor("Close");
    shot("about");
    // The texts are made by `just android-release` from what the APK holds.
    tap("Code and fonts");
    waitFor("banki ships code and fonts of other people. Their licences follow.");
    shot("licences");
    tap("Decks");

    tap("Import");
    waitFor("Add an Anki deck");
    shot("import");
    tap("Choose a file");
    pick("not-a-deck.txt");
    waitFor("This file isn't an Anki deck.");
    shot("import-error");

    // A big deck: the count must move, and Cancel must stop it with nothing saved.
    tap("Try another file");
    pick("big.apkg");
    // The screen is never still while the count runs, so it cannot be read: tap where Cancel is (pixel_6, 1080x2400).
    sleep(2500);
    screencap(join(shots, "working-cancel.png"));
    tapAt({ x: 540, y: 1080 });
    waitFor("Add an Anki deck");
    tap("Decks");
    waitFor("No decks yet.");
    console.log("cancel works");
  });
  part("big", () => {
    fresh();
    importFile("big.apkg");
    const before = Date.now();
    // Two pictures a little apart: the count moves.
    sleep(1000);
    screencap(join(shots, "working-1.png"));
    sleep(500);
    screencap(join(shots, "working-2.png"));
    waitFor(/is in\.$/, 600_000);
    console.log("the big import took about", Math.round((Date.now() - before) / 1000), "s");
    shot("import-result-big");
    // The dot on Backup shows: there are decks and no backup.
    waitFor("Backup, not saved yet");

    // A big collection: back it up, export it and restore it. Each shows that it works on it, and says how long.
    const timed = (what, button, done) => {
      const { x, y } = waitFor(button);
      const from = Date.now();
      // Tap and shoot in one command on the phone: the work may be done in a second.
      adb("shell", `input tap ${Math.round(x)} ${Math.round(y)}; for i in 1 2 3; do screencap -p /sdcard/working-$i.png; done`);
      for (const i of [1, 2, 3]) adb("pull", `/sdcard/working-${i}.png`, join(shots, `working-${what}-${i}.png`));
      done();
      console.log(`big ${what}: ${Math.round((Date.now() - from) / 1000)} s with the dialog and the screen reads`);
    };
    const big = watchDownloads();
    tap(/^Backup/);
    timed("backup", "Back up everything", () => {
      waitFor(/^save$/i, 300_000);
      save();
      waitFor("Backup saved.", 120_000);
    });
    const bigBackup = newFile(big, "banki");
    tap("Decks");
    tap("Big deck");
    tap("Deck menu");
    timed("export", "Export to Anki", () => {
      waitFor(/^save$/i, 300_000);
      save();
      waitFor("Exported Big deck.", 120_000);
    });
    tap("Decks");
    restoreFile(bigBackup.split("/").pop());
    timed("restore", "Restore", () => waitFor("Backup restored.", 600_000));
    for (const n of big()) adb("shell", `rm '/sdcard/Download/${n}'`);
    bigList();
  });
  part("files", () => {
    fresh();

    importFile("basic-new.apkg");
    waitFor("Norsk ord is in.");
    shot("import-result");
    importFile("basic-new.apkg");
    waitFor("Norsk ord is already here.");
    shot("already-here");
    tap("Update it");
    waitFor("Norsk ord updated.");
    shot("import-result-update");
    importFile("basic-new.apkg");
    waitFor("Norsk ord is already here.");
    tap("Keep both");
    waitFor("Norsk ord (2) is in.");
    importFile("subdecks.apkg");
    waitFor(/decks are in\.$/);
    shot("import-result-several");
    tap("Back to decks");
    waitFor("Decks");
    shot("decks");

    tap("Study Norsk ord");
    waitFor("Show answer");
    shot("review-front");
    tap("Show answer");
    shot("review-back");
    tap("Good");
    waitFor("Show answer");
    tap("Exit");
    waitFor("Study Norsk ord");

    tap("Norsk ord");
    waitFor("Deck menu");
    shot("deck");
    tap("Deck menu");
    waitFor("Export to Anki");
    shot("deck-menu");
    // A closed save dialog saves nothing and says nothing.
    const exported = watchDownloads();
    tap("Export to Anki");
    waitFor(/^save$/i);
    shot("save-export");
    closeDialog();
    waitFor("Export to Anki");
    sleep(1500);
    if (find(/^Exported /) || exported().length) throw new Error("A closed dialog must not export.");
    tap("Export to Anki");
    save();
    waitFor("Exported Norsk ord.");
    screencap(join(shots, "exported-toast.png"));
    adb("pull", newFile(exported, "apkg"), join(work, "phone.apkg"));
    tap("Decks");

    const backedUp = watchDownloads();
    tap(/^Backup/);
    waitFor("Back up everything");
    shot("backup");
    tap("Back up everything");
    waitFor(/^save$/i);
    shot("save-backup");
    closeDialog();
    waitFor(/^No backup yet\./);
    sleep(1500);
    if (find("Backup saved.") || backedUp().length) throw new Error("A closed dialog must not make a backup.");
    back();
    // The dot stays.
    waitFor("Backup, not saved yet");
    shot("backup-cancelled");
    console.log("a closed dialog saves nothing and says nothing");

    tap(/^Backup/);
    tap("Back up everything");
    save();
    waitFor("Backup saved.");
    screencap(join(shots, "saved-toast.png"));
    if (find("Backup, not saved yet")) throw new Error("The dot must be gone after a saved backup.");
    const saved = newFile(backedUp, "banki");
    const name = saved.split("/").pop();
    adb("pull", saved, join(work, "phone.banki"));
    tap(/^Backup/);
    waitFor(/^Last backup: /);
    shot("backup-after");
    back();

    // A deck added after the backup is gone after the restore.
    importFile("media.apkg");
    waitFor(/(is|are) in\.$/);
    restoreFile(name);
    shot("restore-confirm");
    tap("Restore");
    waitFor("Backup restored.");
    screencap(join(shots, "restored-toast.png"));
    const decksNow = () => {
      waitFor("Study Norsk ord");
      return nodes().filter((n) => n.desc.startsWith("Study ")).map((n) => n.desc).join(", ");
    };
    const restored = decksNow();

    tap(/^Backup/);
    tap("Restore from backup");
    pick("not-a-deck.txt");
    waitFor("This is not a banki backup.");
    shot("restore-error");
    back();

    stop();
    start();
    waitFor("Decks", 60_000);
    if (decksNow() !== restored) throw new Error(`After a restart the decks differ: ${decksNow()} / ${restored}`);
    console.log("the data is there after a restart:", restored);

    console.log("checking the phone's files in the web engine");
    webStep("check");
    copyFileSync(join(work, "web.banki"), join(shots, "web.banki"));
    push(join(work, "web.banki"), "web.banki");
    restoreFile("web.banki");
    tap("Restore");
    // The last deck of the list may be below the screen.
    const fromWeb = () => {
      waitFor("Study Norsk ord", 60_000);
      adb("shell", "input", "swipe", "540", "1800", "540", "700", "300");
      waitFor("Study From the web");
    };
    fromWeb();
    console.log("a web backup restores on the phone");

    // A database that cannot be opened, and the way back.
    stop();
    adb("shell", `echo 'not a database' > ${DATA}/files/SQLite/banki.db; rm -f ${DATA}/files/SQLite/banki.db-wal ${DATA}/files/SQLite/banki.db-shm`);
    start();
    waitFor("banki couldn't open your decks.", 60_000);
    shot("cannot-open");
    tap("Restore from backup");
    pick("web.banki");
    waitFor("This replaces what is here now.");
    tap("Restore");
    fromWeb();
    shot("rescued");
    // A start in dark: the system bars take the theme they start in.
    stop();
    night(true);
    start();
    waitFor("Study Norsk ord", 60_000);
    sleep(1000);
    screencap(join(shots, "start-in-dark.png"));
    night(false);
  });
  part("maths", () => {
    // A card with a formula. The card face is a web page: look at these shots for the app's fonts and the maths font.
    fresh();
    push(join(fixtures, "maths.apkg"), "maths.apkg");
    importFile("maths.apkg");
    waitFor("Study now");
    tap("Study now");
    waitFor("Show answer");
    sleep(3000);
    shot("maths-front");
    tap("Show answer");
    sleep(2000);
    shot("maths-back");
  });
  part("review", reviewSteps);
  part("editor", cardsAndDecks);
  part("pencil", pencilSteps);
  part("picture-cards", pictureCardSteps);
  part("pictures", pictureSteps);
  part("search", searchSelectAndStudy);
  part("sound", soundSteps);
  part("large", largeSteps);
  part("screens", screenSteps);
  part("parity", paritySteps);
  if (failures.length > 0) {
    console.log(`${failures.length} parts failed:\n${failures.join("\n")}`);
    process.exitCode = 1;
  }
  console.log("done: shots in", shots);
} finally {
  cleanUp();
}
