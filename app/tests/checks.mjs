// `just quick` and `just full`, from the repo root: `node app/tests/checks.mjs quick` or `full [--force]`.
// quick runs only what the changed files can break. It starts a browser only with `--ui`.
// full runs every check, but not a check that passed before on the same files.
// Both run one check at a time, on a quarter of the threads. Node only, so it needs no install.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

// ---------------------------------------------------------------- the checks of `just full`

// Each check reads every file that git knows, or would know, except the paths in `skips`.
// So a new file is an input until a line here says that it is not.
// A path goes in `skips` only when the check cannot read it.
const DOCS = /^(docs\/|\.github\/|\.claude\/|LICENSE$)|\.md$/;
const PHONE = /^mobile\//;
const UICHECK_JSON = /^uicheck\.json$/;
const UNIT_TESTS = /^app\/src\/.*\.test\.tsx?$/;
// The scripts that one check starts. No check loads the script of another. A file that is not named here
// (a helper such as speech.mjs, or a new file) is an input of every check.
const otherScripts = (...own) => new RegExp(`^app/tests/(${['offline', 'tabs', 'keys', 'sync', 'walk', 'ui'].filter((s) => !own.includes(s)).join('|')})\\.mjs$`);
const browserSkips = (name) => [DOCS, PHONE, UICHECK_JSON, UNIT_TESTS, otherScripts(name)];

export const CHECKS = [
  { name: 'audit', cmd: ['just', 'audit'], extra: 'uicheck', skips: [DOCS, PHONE, otherScripts('walk', 'ui')] },
  { name: 'check', cmd: ['just', 'check'], skips: [DOCS, UICHECK_JSON] },
  { name: 'offline', cmd: ['just', 'offline'], skips: browserSkips('offline') },
  { name: 'tabs', cmd: ['just', 'tabs'], skips: browserSkips('tabs') },
  { name: 'keys', cmd: ['just', 'keys'], skips: browserSkips('keys') },
  { name: 'sync', cmd: ['just', 'sync'], skips: browserSkips('sync') },
  { name: 'verify-export', cmd: ['just', 'verify-export'], extra: 'anki', skips: [DOCS, PHONE, UICHECK_JSON, /^app\/src\/(?!engine\/export\.test\.ts$).*\.test\.tsx?$/, otherScripts()] },
  // The format check copies the whole tree.
  { name: 'flake', cmd: ['nix', 'flake', 'check'], skips: [] },
];

// ---------------------------------------------------------------- files and keys

const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const list = (root, ...args) => git(root, ...args, '-z').split('\0').filter(Boolean);
const untracked = (root) => list(root, 'ls-files', '--others', '--exclude-standard');

function contentHash(file) {
  try {
    const stat = fs.lstatSync(file);
    const bytes = stat.isSymbolicLink() ? fs.readlinkSync(file) : fs.readFileSync(file);
    return `${stat.mode & 0o111 ? 'x' : '-'}${createHash('sha256').update(bytes).digest('hex')}`;
  } catch (e) {
    if (e.code === 'ENOENT') return null; // deleted
    throw e;
  }
}

/**
 * The key of one check: its name, its command, `extra` (what it reads outside the repo), and the
 * path and content of each input, as on disk. Nix does not see a file that git does not track,
 * so "tracked" is part of the key too.
 */
export function inputsKey(root, check, extra = '') {
  const inputs = (f) => f === 'flake.lock' || !check.skips.some((s) => s.test(f));
  const files = [...list(root, 'ls-files').map((f) => [f, 'T']), ...untracked(root).map((f) => [f, 'U'])];
  const hash = createHash('sha256').update(JSON.stringify([check.name, check.cmd, extra]));
  for (const [file, known] of files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!inputs(file)) continue;
    const content = contentHash(path.join(root, file));
    if (content !== null) hash.update(`\n${JSON.stringify(file)} ${known} ${content}`);
  }
  return hash.digest('hex');
}

/**
 * Runs a check unless it passed before with the same key. A pass is stored only when `run` returns 0
 * and the key is the same before and after the run.
 */
export async function cached({ store, name, key, run, force = false }) {
  const before = await key();
  const pass = path.join(store, `${name}-${before}`);
  if (!force && fs.existsSync(pass)) return { skipped: fs.readFileSync(pass, 'utf8').trim(), code: 0 };
  const code = await run();
  if (code !== 0) return { code, stored: false };
  if ((await key()) !== before) return { code, stored: false, changed: true };
  fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(pass, `${new Date().toLocaleString('sv-SE')}\n`);
  return { code, stored: true };
}

// ---------------------------------------------------------------- what a change can break

const APP_SETUP = /^(app\/(package(-lock)?\.json|tsconfig\.json|vitest\.config\.ts|vite\.config\.ts)|flake\.(nix|lock))$/;
const APP_SOURCE = /^app\/(src\/|public\/|index\.html$)/;
const PHONE_PARTS = /^(mobile\/|app\/src\/(engine|shell)\/|app\/src\/styles\/tokens\.css$|app\/tests\/fixtures\/)/;
const UI = /^(app\/(src\/(components|shell|styles|pwa)\/|src\/.*\.(tsx|css)$|public\/|index\.html$|vite\.config\.ts$|package-lock\.json$|tests\/(walk|ui)\.mjs$)|uicheck\.json$)/;
const SERVER = /^server\//;
// The server, and what it takes from the app.
const SERVER_PARTS = /^(server\/|app\/src\/engine\/sync\/wire\.ts$|flake\.(nix|lock)$)/;
const NOTHING = /^(\.gitignore|\.editorconfig)$/;
/** A test that opens files by path. `vitest --changed` follows imports only, so it misses these files. */
export const READS_FILES = /readFileSync|readFile\(|readdirSync|new URL\(/;

/**
 * The steps for `just quick`. `changed`: paths from the repo root, deleted ones too.
 * `tests`: unit test file (from the repo root) to its text. `base`: the merge base.
 */
export function plan(changed, tests, base, browser = false) {
  const run = [];
  const skip = [];
  const hit = (re) => changed.filter((f) => re.test(f) && !DOCS.test(f));
  const why = (files) => (files.length > 2 ? `${files.slice(0, 2).join(', ')} and ${files.length - 2} more` : files.join(', '));
  const step = (name, files, not, cmd, more = {}) => {
    if (!files.length) skip.push({ name, why: not });
    else if (more.browser && !browser) skip.push({ name, why: `needs a browser, run \`just quick --ui\`: ${why(files)}` });
    else run.push({ name, cmd, why: why(files), ...more });
  };
  const known = [APP_SETUP, APP_SOURCE, PHONE, SERVER, UI, NOTHING, DOCS, /^app\/tests\//, /^justfile$/];
  const unknown = changed.filter((f) => !known.some((k) => k.test(f)));
  const setup = [...hit(APP_SETUP), ...unknown];
  const source = hit(APP_SOURCE);

  step('format', changed.length ? changed : ['nothing changed'], '', ['nix', 'flake', 'check']);
  step('types', [...setup, ...source], 'no app code or config changed', ['npx', 'tsc', '--noEmit'], { cwd: 'app' });

  if (setup.length) {
    step('tests', setup, '', ['npm', 'test'], { cwd: 'app' });
  } else {
    step('tests', source, 'no app code or config changed', ['npx', 'vitest', 'run', '--changed', base, '--passWithNoTests'], { cwd: 'app' });
    // Tests that read a changed file by path.
    const data = hit(/^app\/(tests\/fixtures|public)\//);
    const read = Object.entries(tests)
      .filter(([test, text]) => READS_FILES.test(text) && (data.length > 0 || changed.some((f) => f !== test && new RegExp(`["'/\`]${path.basename(f).replace(/[^\w-]/g, '\\$&')}["'\`]`).test(text))))
      .map(([test]) => test);
    step('file tests', read, 'no test reads a changed file by path', ['npx', 'vitest', 'run', ...read.map((t) => t.slice('app/'.length))], { cwd: 'app' });
  }

  step('phone', [...hit(PHONE_PARTS), ...setup], 'no phone, engine, shell, token or fixture file changed', ['just', 'check-mobile']);
  step('server', hit(SERVER_PARTS), 'no server or wire file changed', ['just', 'check-server']);
  step('own tests', hit(/^(justfile|app\/tests\/checks(\.test)?\.mjs)$/), 'the check runner did not change', ['node', '--test', 'app/tests/checks.test.mjs']);

  const ui = hit(UI).filter((f) => !UNIT_TESTS.test(f));
  step('ui audit', ui, 'no screen, style or walk file changed', ['just', 'audit', '--quick'], { heavy: true, browser: true });
  // The audit runs the static check itself.
  if (!ui.length || !browser) step('ui static', [...hit(/^app\/(src\/|index\.html$)/), ...hit(UICHECK_JSON)], 'no app source changed', ['static']);

  step('offline', hit(/^app\/(tests\/offline\.mjs|src\/pwa\/|vite\.config\.ts)/), 'offline code did not change (just full runs it)', ['just', 'offline'], { heavy: true, browser: true });
  step('tabs', hit(/^app\/(tests\/tabs\.mjs|src\/store\/(?!.*\.test\.)|vite\.config\.ts)/), 'storage did not change (just full runs it)', ['just', 'tabs'], { heavy: true, browser: true });
  step('sync', hit(/^(app\/(tests\/sync\.mjs|src\/engine\/sync\/(?!.*\.test\.)|src\/shell\/(sync-|account\.)|src\/pwa\/|vite\.config\.ts)|server\/(?!.*\.test\.|testing\.ts))/), 'sync did not change (just full runs it)', ['just', 'sync'], { heavy: true, browser: true });
  step('keys', hit(/^app\/(tests\/(keys|speech)\.mjs|src\/shell\/keys\.ts$)/), 'key code did not change (just full runs it)', ['just', 'keys'], { heavy: true, browser: true });
  step('verify-export', hit(/^app\/(src\/engine\/export(\/|\.test\.ts$)|tests\/fixtures\/verify_export\.py$)/), 'export did not change (just full runs it)', ['just', 'verify-export'], { heavy: true });
  return { run, skip };
}

/** The files that differ from the merge base with master: committed, not committed, and new. */
export function changedFiles(root) {
  let base = null;
  for (const ref of ['master', 'origin/master']) {
    try {
      base = git(root, 'merge-base', 'HEAD', ref).trim();
      break;
    } catch {}
  }
  if (!base) return { base: 'HEAD', files: [...list(root, 'ls-files'), ...untracked(root)] };
  return { base, files: [...new Set([...list(root, 'diff', '--name-only', '--no-renames', base), ...untracked(root)])] };
}

// ---------------------------------------------------------------- the computer

/** `0-2,8` to [0, 1, 2, 8]. */
const cpuList = (text) => text.split(',').flatMap((part) => {
  const [from, to = from] = part.split('-').map(Number);
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
});

/**
 * Lowest CPU and disk priority, and a quarter of the threads (`CHECK_CPUS` sets the number).
 * Programs that start later get the same. CI has its computer to itself, so it keeps all threads.
 */
export function lowPriority() {
  try {
    os.setPriority(19);
  } catch {}
  const quiet = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    quiet('ionice', ['-c3', '-p', String(process.pid)]);
  } catch {} // not Linux, or no ionice
  if (process.env.CI) return;
  try {
    // Of the threads that we may use now: `taskset` or a container may have taken some away.
    const now = cpuList(quiet('taskset', ['-c', '-p', String(process.pid)]).split(':').at(-1).trim());
    const most = Number(process.env.CHECK_CPUS) || Math.max(1, Math.floor(os.cpus().length / 4));
    if (now.length > most) quiet('taskset', ['-a', '-c', '-p', now.slice(0, most).join(','), String(process.pid)]);
  } catch {} // not Linux, or no taskset
}

/** Runs `job` for each item, at most `size` at a time. Keeps the order of the results. */
export async function pool(items, size, job) {
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await job(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return results;
}

// One heavy run on the computer at a time, for all worktrees. The lock lives as long as this process:
// `flock` locks the open file that we pass to it, and we keep that file open. The checks do not get the file.
let locked = null;
export function lock() {
  if (process.env.BANKI_CHECKS_LOCKED) return Promise.resolve();
  locked ??= (async () => {
    const file = process.env.BANKI_CHECKS_LOCK
      ?? (process.env.XDG_RUNTIME_DIR
        ? path.join(process.env.XDG_RUNTIME_DIR, 'banki-checks.lock')
        : path.join(os.tmpdir(), `banki-checks-${process.getuid?.() ?? 0}.lock`));
    const fd = fs.openSync(file, 'a');
    const flock = (...args) => new Promise((resolve) => {
      spawn('flock', [...args, '3'], { stdio: ['ignore', 'inherit', 'inherit', fd] })
        .on('error', () => resolve(null)) // no flock: run without a lock
        .on('close', resolve);
    });
    if ((await flock('-n')) === 1) {
      console.log('waiting: another worktree runs heavy checks');
      await flock();
    }
  })();
  return locked;
}

// ---------------------------------------------------------------- running

const exec = promisify(execFile);
const alive = (group) => {
  try {
    process.kill(-group, 0);
    return true;
  } catch {
    return false;
  }
};

// Each check runs in its own process group. On Ctrl+C or a kill, stop that group and wait until all of it
// has ended. Only then end: the lock goes with this process.
let current = null;
let stopping = false;
async function stop(signal) {
  if (stopping) return;
  stopping = true;
  if (current) {
    try {
      process.kill(-current, signal);
    } catch {}
    while (alive(current)) await new Promise((r) => setTimeout(r, 100));
  }
  process.exit(130);
}
/** Runs a command with its output in a log file. Shows the end of the log when it fails. */
async function runLogged(root, name, cmd, cwd = '.') {
  // Not in the temp folder: `nix develop` removes that one when it ends.
  const logs = path.join(git(root, 'rev-parse', '--absolute-git-dir').trim(), 'banki-check-logs');
  fs.mkdirSync(logs, { recursive: true });
  const log = path.join(logs, `${name.replaceAll(' ', '-')}.log`);
  const fd = fs.openSync(log, 'w');
  const start = Date.now();
  console.log(`start ${name}: ${cmd.join(' ')}`);
  const code = await new Promise((resolve) => {
    const child = spawn(cmd[0], cmd.slice(1), { cwd: path.join(root, cwd), detached: true, stdio: ['ignore', fd, fd], env: { ...process.env, BANKI_CHECKS_LOCKED: '1' } });
    current = child.pid;
    child
      .on('error', (e) => {
        fs.writeSync(fd, `${e}\n`);
        resolve(127);
      })
      .on('close', (c) => resolve(c ?? 1));
  });
  fs.closeSync(fd);
  if (stopping) await new Promise(() => {}); // start nothing more: `stop` ends the process
  current = null;
  const took = `${Math.round((Date.now() - start) / 1000)} s`;
  if (code !== 0) console.log(`---- ${name}: last lines of ${log}\n${fs.readFileSync(log, 'utf8').trimEnd().split('\n').slice(-40).join('\n')}\n----`);
  console.log(`${code === 0 ? 'ok   ' : 'FAIL '} ${name}, ${took}`);
  return { code, took, log };
}

const uicheckRef = async (root) => (await exec('just', ['--evaluate', 'uicheck'], { cwd: root })).stdout.trim();

// What a check reads outside the repo. `null`: we cannot tell, so the check runs and no pass is stored.
async function outside(root, kind) {
  if (!kind) return '';
  try {
    if (kind === 'uicheck') {
      const { stdout } = await exec('nix', ['flake', 'metadata', '--json', await uicheckRef(root)], { cwd: root });
      return JSON.parse(stdout).locked.narHash ?? null;
    }
    return (await exec('nix', ['eval', '--raw', 'nixpkgs#anki.lib'], { cwd: root })).stdout;
  } catch {
    return null;
  }
}

/** New files in app/ and server/ and new .nix files: nix builds only what git knows. */
function tellGit(root) {
  const files = untracked(root).filter((f) => /^(app|server)\/|\.nix$/.test(f) && !f.startsWith('app/tests/checks'));
  if (!files.length) return;
  git(root, 'add', '--intent-to-add', '--', ...files);
  console.log(`git add -N (nix sees only files that git knows): ${files.join(', ')}`);
}

const needs = (root, ...recipes) => execFileSync('just', recipes, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });

async function quick(root, browser) {
  const { base, files } = changedFiles(root);
  const tests = Object.fromEntries(
    [...list(root, 'ls-files', 'app/src'), ...untracked(root)]
      .filter((f) => UNIT_TESTS.test(f) && fs.existsSync(path.join(root, f)))
      .map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]),
  );
  const { run, skip } = plan(files, tests, base, browser);
  console.log(`${files.length} changed file(s) since ${base.slice(0, 7)}`);
  tellGit(root);
  if (run.some((s) => s.name !== 'format')) needs(root, 'deps');
  const results = [];
  for (const s of run) {
    if (s.heavy) await lock();
    const cmd = s.cmd[0] === 'static' ? ['nix', 'run', `${await uicheckRef(root)}#static`, '--', '.'] : s.cmd;
    results.push({ ...s, ...(await runLogged(root, s.name, cmd, s.cwd)) });
  }
  console.log('');
  for (const r of results) console.log(`ran   ${r.name.padEnd(13)} ${r.code === 0 ? 'ok  ' : 'FAIL'} ${r.took.padStart(5)}  ${r.why}`);
  for (const s of skip) console.log(`skip  ${s.name.padEnd(13)} ${s.why}`);
  return results.some((r) => r.code !== 0) ? 1 : 0;
}

// Install, and remake the one tracked file that a check writes, before the files are hashed.
function prepare(root) {
  needs(root, 'deps', 'mobile-deps');
  execFileSync('npm', ['run', '--silent', 'theme'], { cwd: path.join(root, 'mobile'), stdio: ['ignore', 'ignore', 'inherit'] });
}

export async function full(root, { force = false, checks = CHECKS, setUp = prepare } = {}) {
  const store = path.join(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir').trim(), 'banki-checks');
  tellGit(root);
  const keyOf = async (check) => {
    const extra = await outside(root, check.extra);
    return extra === null ? `unknown-${Math.random().toString(36).slice(2)}` : inputsKey(root, check, extra);
  };
  const passed = async (check) => !force && fs.existsSync(path.join(store, `${check.name}-${await keyOf(check)}`));
  const todo = [];
  for (const check of checks) if (!(await passed(check))) todo.push(check);
  if (todo.length) {
    await lock();
    setUp(root);
  }
  const results = [];
  for (const check of checks) {
    let ran = null;
    const r = await cached({
      store,
      name: check.name,
      force,
      key: () => keyOf(check),
      run: async () => {
        await lock();
        ran = await runLogged(root, check.name, check.cmd);
        return ran.code;
      },
    });
    results.push({ check, ...r, ...ran });
  }
  console.log('');
  for (const r of results) {
    const name = r.check.name.padEnd(13);
    if (r.skipped) console.log(`skip  ${name} passed on the same files at ${r.skipped}`);
    else console.log(`ran   ${name} ${r.code === 0 ? 'ok  ' : 'FAIL'} ${r.took.padStart(5)}${r.changed ? '  files changed during the run, so the pass is not stored' : ''}${r.code ? `  log: ${r.log}` : ''}`);
  }
  return results.some((r) => r.code !== 0) ? 1 : 0;
}

if (process.argv[1] && import.meta.filename === fs.realpathSync(process.argv[1])) {
  const [mode, ...flags] = process.argv.slice(2);
  const allowed = { quick: '--ui', full: '--force' }[mode];
  if (!allowed || flags.some((f) => f !== allowed)) {
    console.error('usage: checks.mjs quick [--ui] | full [--force]');
    process.exit(2);
  }
  const root = git(process.cwd(), 'rev-parse', '--show-toplevel').trim();
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => stop(s));
  lowPriority();
  const start = Date.now();
  const code = mode === 'quick' ? await quick(root, flags.includes('--ui')) : await full(root, { force: flags.includes('--force') });
  console.log(`${mode}: ${code ? 'FAILED' : 'ok'} in ${Math.round((Date.now() - start) / 1000)} s`);
  process.exit(code);
}
