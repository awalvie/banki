// The licence texts of the packages in a build, read from the installed packages. The web build
// (vite.config.ts) and the phone app (mobile/scripts/gen-licences.mjs) use it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const LICENCE_FILE = /^(licen[cs]e|copying|notice|unlicense)(-[\w.]+)?(\.(md|markdown|txt))?$/i;
// temml's chemistry part comes from MathJax and has its own licence, in the head of its source file.
const MHCHEM = /\/node_modules\/temml\/contrib\/mhchem\//;

const read = (file) => readFileSync(file, "utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n").trim();

/** The folder and name of the package that holds `file`, or null for our own files. */
function packageOf(file) {
  const found = /^(.*[\\/]node_modules[\\/])((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(file);
  return found && { dir: found[1] + found[2], name: found[2].replaceAll("\\", "/") };
}

/**
 * `files`: paths of everything in the build, also of other people's fonts. A query after `?` is cut.
 * `bare` names the packages with no licence file: the text says so, and gives no text of its own.
 */
export function licences(files) {
  const packages = new Map();
  let chemistry = null;
  for (const raw of files) {
    const file = raw.split("?")[0];
    const found = packageOf(file);
    // Virtual modules of the bundler are not files.
    if (!found || file.startsWith("\0") || !existsSync(join(found.dir, "package.json"))) continue;
    const { version, license } = JSON.parse(read(join(found.dir, "package.json")));
    packages.set(`${found.name} ${version}`, { ...found, license });
    if (MHCHEM.test(file.replaceAll("\\", "/"))) chemistry = found.dir;
  }

  const bare = [];
  const parts = [...packages].sort(([a], [b]) => a.localeCompare(b, "en")).map(([title, { dir, license }]) => {
    const texts = readdirSync(dir).filter((f) => LICENCE_FILE.test(f)).sort().map((f) => read(join(dir, f)));
    if (!texts.some(Boolean)) bare.push(title);
    return [`${title}${license ? ` (${license})` : ""}`, ...(texts.length ? texts : ["This package has no licence file."])].join("\n\n");
  });

  if (chemistry) {
    // The comments at the top of the source, which name the authors and the licence.
    const source = read(join(chemistry, "contrib/mhchem/mhchem.js"));
    const head = source.slice(source.indexOf("/***"), source.indexOf("*/", source.indexOf("Licensed under")) + 2);
    // The Apache licence asks for a copy of its text. A package in the build must bring it (dompurify does).
    if (!head.includes("Apache License") || !parts.some((p) => /Apache License\s+Version 2\.0[\s\S]+TERMS AND CONDITIONS/.test(p))) {
      throw new Error("licences: no text of the Apache License 2.0 for temml's mhchem");
    }
    parts.push(`temml mhchem (Apache-2.0)\nThe full text of the Apache License 2.0 is in the part on dompurify.\n\n${head}`);
  }

  const intro = "banki ships code and fonts of other people. Their licences follow.";
  return {
    text: `${[intro, ...parts].join(`\n\n${"-".repeat(40)}\n\n`)}\n`,
    names: [...new Set([...packages.values()].map((p) => p.name))],
    bare,
  };
}
