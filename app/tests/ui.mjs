// Runs uicheck in parallel: `node app/tests/ui.mjs audit|shots <uicheck flake> [--dark] [--quick] [--only <part>,...]`, from the repo root.
// It builds the app once, serves it on a free port, and starts one browser for each part of the walk,
// at most 3 at a time (UI_JOBS changes that), at the lowest priority, on a quarter of the threads.
// --quick (audit): phone and desktop, light, default mode only.
// --only (audit): only these parts of the walk (`PARTS` in walk.mjs), default mode only: `--quick --only sync,list`.
// So two runs (in two worktrees, say) do not get in each other's way.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { lowPriority, pool } from './checks.mjs';

const [tool, uicheck, ...args] = process.argv.slice(2);
const quick = args.includes('--quick');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const flags = args.filter((a) => a !== '--quick' && a !== '--only' && a !== only);
// The quick audit has four parts. They wait more than they work, and the threads are capped anyway.
const jobs = Number(process.env.UI_JOBS) || (quick ? 4 : 3);
if (!['audit', 'shots'].includes(tool) || !uicheck || (args.includes('--only') && (!only || tool !== 'audit'))) {
  console.error('usage: ui.mjs audit|shots <uicheck flake> [--dark] [--quick] [--only <part>,...]');
  process.exit(2);
}
lowPriority();
const dir = process.cwd();
const cfg = JSON.parse(fs.readFileSync('uicheck.json', 'utf8'));
const build = (ref) => execFileSync('nix', ['build', '--no-link', '--print-out-paths', ref], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const bin = (ref) => {
  const folder = path.join(build(ref), 'bin');
  return path.join(folder, fs.readdirSync(folder)[0]);
};
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

const checker = bin(`${uicheck}#${tool}`);
const app = bin('.');
const port = await freePort();
// With a data folder, so the walk sees sync and logins too.
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-ui-data-'));
const server = spawn(app, { env: { ...process.env, PORT: String(port), BANKI_DATA: data }, stdio: 'ignore' });
const temp = [data];
const clean = () => {
  server.kill();
  for (const f of temp) fs.rmSync(f, { recursive: true, force: true });
};
process.on('exit', clean);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));

// Each part: its own config file next to uicheck.json (uicheck reads paths from there), without a server of its own.
// The audit also splits by the walk's modes. Shots do not: one contact sheet shows every mode.
const { modes, halves, partNames } = await import(path.resolve(cfg.walk));
const all = cfg.audit.viewports.flatMap((vp) => (tool === 'audit' ? ['light', 'dark'].flatMap((scheme) => modes.flatMap((m) => (m.name === 'default' ? (only ? [only.split(',')] : halves).map((walk, i) => ({ vp, scheme, mode: m.name, walk, half: only ? undefined : i + 1 })) : only ? [] : [{ vp, scheme, mode: m.name }]))) : [{ vp }]));
const parts = quick && tool === 'audit' ? all.filter((p) => ['phone', 'desktop'].includes(p.vp.name) && p.scheme === 'light' && p.mode === 'default') : all;
const unknown = (only?.split(',') ?? []).filter((n) => !partNames.includes(n));
if (unknown.length) {
  console.error(`no such part: ${unknown.join(', ')}. There are: ${partNames.join(', ')}`);
  process.exit(2);
}
if (!parts.length) throw new Error('ui.mjs: no part of the walk to run');
const run = ({ vp, scheme, mode, walk, half }) => new Promise((resolve) => {
  const name = [vp.name, scheme, mode, half].filter(Boolean).join('-');
  const file = path.join(dir, `.uicheck-${process.pid}-${name}.json`);
  const out = `.uicheck-${process.pid}-${name}-shots`;
  temp.push(file);
  if (tool === 'shots') temp.push(path.join(dir, out));
  const { server: _, ...rest } = cfg;
  fs.writeFileSync(file, JSON.stringify({ ...rest, baseUrl: `http://localhost:${port}`, shots: { dir: out }, audit: { ...cfg.audit, viewports: [vp], ...(scheme && { schemes: [scheme] }) } }));
  let text = '';
  const child = spawn(checker, [file, ...flags, ...(mode ? ['--mode', mode] : [])], { env: { ...process.env, ...(walk && { WALK_PARTS: walk.join(',') }) } });
  child.stdout.on('data', (d) => (text += d));
  child.stderr.on('data', (d) => (text += d));
  child.on('close', (code) => resolve({ name, out, code, text }));
});

const results = await pool(parts, jobs, run);
let bad = false;
if (tool === 'shots') {
  fs.rmSync('shots', { recursive: true, force: true });
  fs.mkdirSync('shots');
}
for (const { name, out, code, text } of results) {
  // A part that saw no screen proves nothing.
  const seen = tool === 'audit' ? /^(ok {2}|FAIL) \S/m.test(text) : /^\S+\.png$/m.test(text);
  if (code !== 0 || !seen || (tool === 'shots' && /walk-error/.test(text))) bad = true;
  console.log(`== ${name}${seen ? '' : ': saw no screen'}\n${text.trim()}`);
  if (tool === 'shots' && fs.existsSync(out)) for (const f of fs.readdirSync(out)) fs.renameSync(path.join(out, f), path.join('shots', f));
}
process.exit(bad ? 1 : 0);
