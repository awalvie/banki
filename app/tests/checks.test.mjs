// The tests of checks.mjs: `node --test app/tests/checks.test.mjs` (`just check` runs them).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { cached, changedFiles, CHECKS, full, inputsKey, plan, pool } from './checks.mjs';

// A git repo with `files`, all committed.
function repo(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-checks-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: root });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  git('init', '-q', '-b', 'master');
  for (const [file, text] of Object.entries(files)) write(file, text);
  git('add', '-A');
  git('commit', '-q', '-m', 'start');
  return { root, git, write };
}

const TREE = { 'app/src/a.ts': 'a', 'docs/x.md': 'x', 'mobile/m.ts': 'm', 'flake.lock': '{}', 'app/tests/keys.mjs': 'k' };
const offline = CHECKS.find((c) => c.name === 'offline');

test('the key changes with a changed, new, deleted or renamed input', (t) => {
  const { root, git, write } = repo(t, TREE);
  const key = () => inputsKey(root, offline);
  const seen = [key()];
  const differs = (what) => {
    const next = key();
    assert.ok(!seen.includes(next), what);
    seen.push(next);
  };
  write('app/src/a.ts', 'changed');
  differs('changed');
  write('app/src/new.ts', 'n');
  differs('new');
  git('add', 'app/src/new.ts'); // nix sees it from now on
  differs('tracked');
  fs.renameSync(path.join(root, 'app/src/new.ts'), path.join(root, 'app/src/other.ts'));
  differs('renamed');
  fs.rmSync(path.join(root, 'app/src/a.ts'));
  differs('deleted');
  write('flake.lock', '{ }');
  differs('flake.lock');
  assert.notEqual(inputsKey(root, offline, 'one'), inputsKey(root, offline, 'two'));
  assert.notEqual(inputsKey(root, { ...offline, cmd: ['just', 'other'] }), key());
});

test('the key does not change with a file that is no input, or with a commit', (t) => {
  const { root, git, write } = repo(t, TREE);
  const before = inputsKey(root, offline);
  write('docs/x.md', 'changed');
  write('mobile/m.ts', 'changed');
  write('mobile/new.ts', 'new');
  write('app/tests/keys.mjs', 'changed');
  assert.equal(inputsKey(root, offline), before);
  git('checkout', '-q', '-b', 'other');
  git('commit', '-q', '-am', 'docs');
  assert.equal(inputsKey(root, offline), before);
});

test('each check counts app code, the lock and the justfile; flake counts every file', (t) => {
  const { root, write } = repo(t, { ...TREE, justfile: 'j' });
  const keys = () => CHECKS.map((c) => inputsKey(root, c));
  for (const file of ['app/src/a.ts', 'justfile', 'flake.lock', 'app/tests/fixtures/new.apkg']) {
    const before = keys();
    write(file, 'changed');
    keys().forEach((key, i) => assert.notEqual(key, before[i], `${CHECKS[i].name}: ${file}`));
  }
  const flake = CHECKS.find((c) => c.name === 'flake');
  const before = inputsKey(root, flake);
  write('docs/x.md', 'changed');
  assert.notEqual(inputsKey(root, flake), before);
});

test('each browser check counts the files that its script imports, also a new one', () => {
  for (const name of ['offline', 'tabs', 'keys']) {
    const check = CHECKS.find((c) => c.name === name);
    const imports = [...fs.readFileSync(new URL(`${name}.mjs`, import.meta.url), 'utf8').matchAll(/from '\.\/([^']+)'/g)].map((m) => `app/tests/${m[1]}`);
    for (const file of [`app/tests/${name}.mjs`, 'app/tests/new-helper.mjs', ...imports]) {
      assert.ok(!check.skips.some((skip) => skip.test(file)), `${name}: ${file}`);
    }
  }
});

test('a pass is stored, and the next run is skipped', async (t) => {
  const { root } = repo(t, TREE);
  let runs = 0;
  const once = (more) => cached({ store: path.join(root, '.git/banki-checks'), name: 'offline', key: () => inputsKey(root, offline), run: async () => (runs++, 0), ...more });
  assert.equal((await once()).stored, true);
  assert.match((await once()).skipped, /^\d{4}-\d\d-\d\d /);
  assert.equal(runs, 1);
  await once({ force: true });
  assert.equal(runs, 2);
});

test('a failure is not stored', async (t) => {
  const { root } = repo(t, TREE);
  const store = path.join(root, '.git/banki-checks');
  let runs = 0;
  const once = () => cached({ store, name: 'offline', key: () => inputsKey(root, offline), run: async () => (runs++, 1) });
  assert.deepEqual(await once(), { code: 1, stored: false });
  await once();
  assert.equal(runs, 2);
  assert.ok(!fs.existsSync(store));
});

test('nothing is stored when files change during the run', async (t) => {
  const { root, write } = repo(t, TREE);
  const store = path.join(root, '.git/banki-checks');
  const result = await cached({ store, name: 'offline', key: () => inputsKey(root, offline), run: async () => (write('app/src/a.ts', 'edit'), 0) });
  assert.deepEqual(result, { code: 0, stored: false, changed: true });
  assert.ok(!fs.existsSync(store));
});

test('changed files: committed on the branch, not committed, new, deleted and both names of a rename', (t) => {
  const { root, git, write } = repo(t, { ...TREE, 'app/src/old.ts': 'long enough to be seen as a rename\n' });
  git('checkout', '-q', '-b', 'work');
  write('app/src/a.ts', 'committed');
  git('commit', '-q', '-am', 'work');
  write('mobile/m.ts', 'not committed');
  write('app/src/new.ts', 'new');
  git('mv', 'app/src/old.ts', 'app/src/moved.ts');
  fs.rmSync(path.join(root, 'docs/x.md'));
  assert.deepEqual(changedFiles(root).files.sort(), ['app/src/a.ts', 'app/src/moved.ts', 'app/src/new.ts', 'app/src/old.ts', 'docs/x.md', 'mobile/m.ts']);
});

const TESTS = {
  'app/src/engine/shows.test.ts': 'readFileSync(new URL(file, import.meta.url)); ["sides.ts", "cloze.ts"]',
  'app/src/engine/media.test.ts': 'readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url))',
  'app/src/engine/day.test.ts': 'import { day } from "./day"',
};
const ran = (...changed) => plan(changed, TESTS, 'BASE').run.map((s) => s.name);
const ranUi = (...changed) => plan(changed, TESTS, 'BASE', true).run.map((s) => s.name);
const step = (name, ...changed) => plan(changed, TESTS, 'BASE').run.find((s) => s.name === name);

test('a server file runs the server checks, and no app tests', () => {
  assert.deepEqual(ran('server/rows.ts'), ['format', 'server']);
  assert.ok(ran('app/src/engine/sync/wire.ts').includes('server'));
  assert.ok(!ran('app/src/engine/day.ts').includes('server'));
});

test('docs run the format check only', () => {
  assert.deepEqual(ran('docs/design/DESIGN.md', 'README.md', 'docs/screenshots/desktop.png'), ['format']);
});

test('an engine file runs the types, its tests and the phone, and no browser', () => {
  assert.deepEqual(ran('app/src/engine/day.ts'), ['format', 'types', 'tests', 'phone', 'ui static']);
  assert.ok(step('tests', 'app/src/engine/day.ts').cmd.includes('BASE'));
});

test('a test that reads a file by path runs when that file changes', () => {
  assert.deepEqual(step('file tests', 'app/src/engine/cloze.ts').cmd, ['npx', 'vitest', 'run', 'src/engine/shows.test.ts']);
  assert.deepEqual(step('file tests', 'app/tests/fixtures/apkg/media.apkg').cmd.slice(3), ['src/engine/shows.test.ts', 'src/engine/media.test.ts']);
  assert.deepEqual(ran('app/tests/fixtures/apkg/media.apkg'), ['format', 'file tests', 'phone']);
});

test('UI files run the small audit with --ui; the phone only for the engine, the shell and the tokens', () => {
  assert.deepEqual(ranUi('app/src/styles/base.css'), ['format', 'types', 'tests', 'ui audit']);
  assert.deepEqual(ranUi('app/src/styles/tokens.css'), ['format', 'types', 'tests', 'phone', 'ui audit']);
  assert.ok(ran('app/src/shell/deck.tsx').includes('phone'));
  assert.ok(ranUi('app/tests/walk.mjs').includes('ui audit'));
  assert.ok(!ranUi('app/src/shell/keys.test.ts').includes('ui audit'));
});

test('without --ui no browser starts, and quick says which check would fit', () => {
  const { run, skip } = plan(['app/src/styles/base.css', 'app/src/pwa/sw.js', 'app/tests/keys.mjs'], TESTS, 'BASE');
  assert.deepEqual(run.map((s) => s.name), ['format', 'types', 'tests', 'ui static']);
  for (const name of ['ui audit', 'offline', 'keys']) assert.match(skip.find((s) => s.name === name).why, /just quick --ui/);
});

test('config, the lock, a phone file and a file that is not mapped', () => {
  assert.deepEqual(step('tests', 'app/package-lock.json').cmd, ['npm', 'test']);
  assert.deepEqual(step('tests', 'flake.lock').cmd, ['npm', 'test']);
  assert.deepEqual(step('tests', 'something-new.json').cmd, ['npm', 'test']);
  assert.deepEqual(ran('mobile/src/ui.tsx'), ['format', 'phone']);
});

test('a changed browser script runs', () => {
  for (const name of ['offline', 'tabs', 'keys']) assert.deepEqual(ranUi(`app/tests/${name}.mjs`), ['format', name]);
  assert.ok(ranUi('app/tests/speech.mjs').includes('keys'));
  assert.ok(ran('app/tests/fixtures/verify_export.py').includes('verify-export'));
});

test('the pool never runs more than its size', async () => {
  let now = 0;
  let most = 0;
  const out = await pool([1, 2, 3, 4, 5], 2, async (n) => {
    most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, 5));
    now--;
    return n;
  });
  assert.deepEqual(out, [1, 2, 3, 4, 5]);
  assert.equal(most, 2);
});

// Fake checks: each adds its name to a file under .git, so we see what ran. `bad` fails.
test('full runs each check once, then skips it until one of its inputs changes', async (t) => {
  const { root, write } = repo(t, TREE);
  process.env.BANKI_CHECKS_LOCKED = '1';
  t.mock.method(console, 'log', () => {});
  const fake = (name, skips, code = 0) => ({ name, skips, cmd: ['sh', '-c', `echo ${name} >> .git/ran; exit ${code}`] });
  const checks = [fake('one', [/^docs\//]), fake('all', []), fake('bad', [], 1)];
  const ran = async (more) => {
    fs.writeFileSync(path.join(root, '.git/ran'), '');
    const code = await full(root, { checks, setUp: () => {}, ...more });
    return [code, ...fs.readFileSync(path.join(root, '.git/ran'), 'utf8').split('\n').filter(Boolean)];
  };
  assert.deepEqual(await ran(), [1, 'one', 'all', 'bad']);
  assert.deepEqual(await ran(), [1, 'bad']);
  write('docs/x.md', 'changed');
  assert.deepEqual(await ran(), [1, 'all', 'bad']);
  write('app/src/a.ts', 'changed');
  assert.deepEqual(await ran(), [1, 'one', 'all', 'bad']);
  assert.deepEqual(await ran({ force: true }), [1, 'one', 'all', 'bad']);
});

test('a second run waits until the first has ended, not only started', { skip: process.platform !== 'linux' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-lock-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, BANKI_CHECKS_LOCK: path.join(dir, 'lock') };
  delete env.BANKI_CHECKS_LOCKED;
  const order = path.join(dir, 'order');
  // Takes the lock, starts and ends a program (a check does that too), and holds on for a while.
  const holder = (name, ms) => new Promise((resolve) => {
    const code = `
      import fs from 'node:fs';
      import { execFileSync } from 'node:child_process';
      import { lock } from ${JSON.stringify(import.meta.resolve('./checks.mjs'))};
      await lock();
      fs.appendFileSync(${JSON.stringify(order)}, '${name} start\\n');
      execFileSync('true');
      await new Promise((r) => setTimeout(r, ${ms}));
      fs.appendFileSync(${JSON.stringify(order)}, '${name} end\\n');`;
    spawn(process.execPath, ['--input-type=module', '-e', code], { env, stdio: 'ignore' }).on('close', resolve);
  });
  const first = holder('first', 800);
  while (!fs.existsSync(order)) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(await Promise.all([first, holder('second', 0)]), [0, 0]);
  assert.equal(fs.readFileSync(order, 'utf8'), 'first start\nfirst end\nsecond start\nsecond end\n');
});
