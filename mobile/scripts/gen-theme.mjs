// Turns the web tokens (app/src/styles/tokens.css) into src/theme.generated.ts. The CSS file is the only source. Run: npm run theme
import { readFileSync, renameSync, writeFileSync } from "node:fs";

const css = readFileSync(new URL("../../app/src/styles/tokens.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const block = (selector) => {
  const start = css.indexOf(selector + " {");
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("\n}", open));
};
const vars = (body) => Object.fromEntries([...body.matchAll(/^\s*--([\w-]+):\s*([^;]+);/gm)].map(([, k, v]) => [k, v.trim()]));

const root = vars(block(":root"));
const dark = { ...root, ...vars(block(':root[data-theme="dark"]')) };

const resolve = (all, v) => {
  const m = /^var\(--([\w-]+)\)$/.exec(v);
  return m ? resolve(all, all[m[1]]) : v;
};
const camel = (k) => k.replace(/-(\w)/g, (_, c) => c.toUpperCase());
const colour = (v) => /^#[0-9a-f]{3,8}$/i.test(v) || v.startsWith("rgba(");

// The colours the web makes with color-mix(). The phone has no color-mix, so they are worked out here.
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, share, b) => "#" + rgb(a).map((v, i) => Math.round(v * share + rgb(b)[i] * (1 - share)).toString(16).padStart(2, "0")).join("");
const mixed = (all) => {
  const of = (k) => resolve(all, all[k]);
  return {
    scrim: `rgba(${rgb(of("scrim-ink")).join(", ")}, ${parseInt(of("scrim-pct")) / 100})`, // --scrim
    dangerSunk: mix(of("danger"), 0.12, of("bg-sunk")), // the import box after an error (import.css)
    rowSub: mix(of("bg-sunk"), 0.5, of("bg")), // a sub-deck row (shell.css)
  };
};
const colours = (all) => ({
  ...Object.fromEntries(Object.entries(all).map(([k, v]) => [k, resolve(all, v)]).filter(([, v]) => colour(v)).map(([k, v]) => [camel(k), v])),
  ...mixed(all),
});
const sizes = Object.fromEntries(
  Object.entries(root).filter(([k, v]) => /^(space|radius|text)-/.test(k) && /^[\d.]+(px|rem)$/.test(v) && !k.startsWith("text-word") && !k.startsWith("text-cloze")).map(([k, v]) => [camel(k), parseFloat(v) * (v.endsWith("rem") ? 16 : 1)]),
);
sizes.controlH = 48;
sizes.rateH = 72; // --rate-h: calc(space-12 + space-6)

const out = `// Made by scripts/gen-theme.mjs from app/src/styles/tokens.css. Do not edit.
export const light = ${JSON.stringify(colours(root), null, 2)} as const;

export const dark = ${JSON.stringify(colours(dark), null, 2)} as const;

export const size = ${JSON.stringify(sizes, null, 2)} as const;
`;
// Type-check and tests both run this, at the same time. A rename is atomic, so neither reads a half-written file.
const target = new URL("../src/theme.generated.ts", import.meta.url);
const next = new URL(`../src/theme.generated.ts.${process.pid}`, import.meta.url);
writeFileSync(next, out);
renameSync(next, target);
