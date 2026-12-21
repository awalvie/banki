// Runs uicheck in parallel: `node app/tests/ui.mjs audit|shots <uicheck flake> [--dark]`, from the repo root.
// It builds the app once, serves it on a free port, and starts one browser for each part of the walk.
// So two runs (in two worktrees, say) do not get in each other's way.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const [tool, uicheck, ...flags] = process.argv.slice(2);
if (!['audit', 'shots'].includes(tool) || !uicheck) {
  console.error('usage: ui.mjs audit|shots <uicheck flake> [--dark]');
  process.exit(2);
}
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
const server = spawn(app, { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
const temp = [];
const clean = () => {
  server.kill();
  for (const f of temp) fs.rmSync(f, { recursive: true, force: true });
};
process.on('exit', clean);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));

// Each part: its own config file next to uicheck.json (uicheck reads paths from there), without a server of its own.
// The audit also splits by the walk's modes. Shots do not: one contact sheet shows every mode.
const { modes } = await import(path.resolve(cfg.walk));
const parts = cfg.audit.viewports.flatMap((vp) => (tool === 'audit' ? ['light', 'dark'].flatMap((scheme) => modes.map((m) => ({ vp, scheme, mode: m.name }))) : [{ vp }]));
const run = ({ vp, scheme, mode }) => new Promise((resolve) => {
  const name = [vp.name, scheme, mode].filter(Boolean).join('-');
  const file = path.join(dir, `.uicheck-${process.pid}-${name}.json`);
  const out = `.uicheck-${process.pid}-${name}-shots`;
  temp.push(file);
  if (tool === 'shots') temp.push(path.join(dir, out));
  const { server: _, ...rest } = cfg;
  fs.writeFileSync(file, JSON.stringify({ ...rest, baseUrl: `http://localhost:${port}`, shots: { dir: out }, audit: { ...cfg.audit, viewports: [vp], ...(scheme && { schemes: [scheme] }) } }));
  let text = '';
  const child = spawn(checker, [file, ...flags, ...(mode ? ['--mode', mode] : [])]);
  child.stdout.on('data', (d) => (text += d));
  child.stderr.on('data', (d) => (text += d));
  child.on('close', (code) => resolve({ name, out, code, text }));
});

const results = await Promise.all(parts.map(run));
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
