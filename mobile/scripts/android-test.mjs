// `just android-test`: drives the release APK on a headless emulator of its own, then stops it. It takes files in
// and out, checks them in the web engine, and shoots every screen in light and dark into shots/android/.
// Run it inside `nix develop .#android`. PORT picks another emulator port.
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
const env = { ...process.env, ANDROID_AVD_HOME: join(work, "avd"), PHONE_DIR: work };
mkdirSync(env.ANDROID_AVD_HOME);
rmSync(shots, { recursive: true, force: true });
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

/** In the system's file picker: find the file in Downloads and take it. */
function pick(name) {
  waitFor(/^(Show roots|Recent|Downloads)$/);
  if (!find("Files in Downloads")) {
    tap("Show roots");
    sleep(800);
    // The list of places lies over the files. "Downloads" is one of them.
    tap("Downloads");
    sleep(800);
  }
  // The list may be longer than the screen.
  for (let i = 0; i < 5 && !find(name); i++) {
    adb("shell", "input", "swipe", "540", "1800", "540", "700", "300");
    sleep(800);
  }
  tap(name);
}

/** The newest file of this kind that the app gave to the share sheet. */
function pullShared(extension, to) {
  const path = adb("shell", `ls -t ${DATA}/cache/share/*/*.${extension} | head -1`).trim();
  if (!path) throw new Error(`No shared .${extension} file.`);
  adb("pull", path, to);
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
  rmSync(work, { recursive: true, force: true });
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => (cleanUp(), process.exit(1)));

try {
  console.log("making fixtures");
  webStep("fixtures");

  if (run("adb", ["devices"]).toString().includes(serial)) throw new Error(`${serial} is in use. Set PORT to another even number.`);
  run("avdmanager", ["create", "avd", "-n", "banki", "-k", "system-images;android-36;default;x86_64", "-d", "pixel_6"], { input: "no\n" });
  emulator = spawn("emulator", ["-avd", "banki", "-port", String(port), "-no-window", "-no-audio", "-no-snapshot", "-no-boot-anim", "-gpu", "swiftshader_indirect"], { env, stdio: "ignore", detached: true });
  console.log("booting", serial);
  adb("wait-for-device");
  for (let i = 0; adb("shell", "getprop", "sys.boot_completed").trim() !== "1"; i++) {
    if (i > 300) throw new Error("The emulator did not boot.");
    sleep(1000);
  }
  adb("root");
  adb("wait-for-device");
  for (const scale of ["window_animation_scale", "transition_animation_scale", "animator_duration_scale"]) adb("shell", "settings", "put", "global", scale, "0");
  night(false);
  adb("install", "-r", apk);
  for (const name of ["basic-new.apkg", "subdecks.apkg", "media.apkg", "not-a-deck.txt"]) push(join(fixtures, name), name);
  push(join(work, "big.apkg"), "big.apkg");

  start();
  waitFor("No decks yet.", 90_000);
  shot("decks-empty");
  tap("About banki");
  waitFor("Close");
  shot("about");
  tap("Close");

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
  sleep(1000);
  screencap(join(shots, "working-cancel.png"));
  tapAt({ x: 540, y: 1080 });
  waitFor("Add an Anki deck");
  tap("Decks");
  waitFor("No decks yet.");
  console.log("cancel works");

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

  // Start again, so the shots that follow hold the decks of the fixtures.
  stop();
  adb("shell", "pm", "clear", PACKAGE);
  start();
  waitFor("No decks yet.", 60_000);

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
  tap("Export to Anki");
  sleep(2500);
  shot("share-export");
  back();
  waitFor("Exported Norsk ord.");
  screencap(join(shots, "exported-toast.png"));
  pullShared("apkg", join(work, "phone.apkg"));
  tap("Decks");

  tap(/^Backup/);
  waitFor("Back up everything");
  shot("backup");
  tap("Back up everything");
  sleep(2500);
  shot("share-backup");
  back();
  waitFor("Backup saved.");
  screencap(join(shots, "saved-toast.png"));
  pullShared("banki", join(work, "phone.banki"));
  push(join(work, "phone.banki"), "phone.banki");
  tap(/^Backup/);
  waitFor(/^Last backup: /);
  shot("backup-after");
  back();

  // A deck added after the backup is gone after the restore.
  importFile("media.apkg");
  waitFor(/(is|are) in\.$/);
  restoreFile("phone.banki");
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
  waitFor("Study From the web");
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
  waitFor("Study From the web");
  shot("rescued");
  // A start in dark: the system bars take the theme they start in.
  stop();
  night(true);
  start();
  waitFor("Study From the web", 60_000);
  sleep(1000);
  screencap(join(shots, "start-in-dark.png"));
  night(false);
  console.log("done: shots in", shots);
} finally {
  cleanUp();
}
