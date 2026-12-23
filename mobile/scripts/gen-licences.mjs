// Writes src/licences.generated.ts: the licence texts of what the Android app ships, shown from About banki.
// It bundles the app as the APK build does and reads the source maps, so the list is what the bundles hold:
// the app's own and the card face's ("use dom"). Run it before a release build (`just android-release` does).
// `--stub`: only make sure that the file exists, for the type check, the tests and a debug build.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { licences } from "../../app/licences.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const target = join(root, "src/licences.generated.ts");

const write = (text) =>
  writeFileSync(target, `// Made by scripts/gen-licences.mjs. Do not edit.\nexport const licences: string = ${JSON.stringify(text)};\n`);

/** The files that went into the bundles: the sources of each source map under `dir`. */
function bundled(dir) {
  const maps = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".map"));
  const sources = maps.flatMap((f) => {
    // The card face's maps are in sections, one for each module.
    const map = JSON.parse(readFileSync(join(dir, f), "utf8"));
    return map.sections ? map.sections.flatMap((part) => part.map.sources) : map.sources;
  });
  // A package's path starts at the project: "/node_modules/...".
  return sources.map((source) => join(root, source));
}

/** The fonts are copies, not imports, so no source map names them: assets/fonts and the card face's own. */
function fonts() {
  const families = readdirSync(join(root, "assets/fonts")).map((f) => `@fontsource/${f.split("-")[0].toLowerCase()}/package.json`);
  const { SHEETS } = createRequire(import.meta.url)("./gen-card-fonts.js");
  return [...families, ...SHEETS].map((f) => resolve(root, "node_modules", f));
}

if (process.argv.includes("--stub")) {
  if (!existsSync(target)) write("");
} else {
  const out = mkdtempSync(join(tmpdir(), "banki-licences-"));
  try {
    // The export reads the file, so it must be there first. Its text does not change what is bundled.
    write("");
    execFileSync("npx", ["expo", "export", "--platform", "android", "--source-maps", "--output-dir", out], {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1" },
    });
    const { text, names, bare } = licences([...bundled(out), ...fonts()]);
    // The card face is a bundle of its own: without its map, temml would be missing.
    const missed = ["react-native", "temml", "@fontsource/onest"].filter((name) => !names.includes(name));
    if (missed.length) throw new Error(`licences: not in the list: ${missed.join(", ")}`);
    for (const name of bare) console.warn(`licences: no licence file: ${name}`);
    write(text);
    console.log(`licences: ${names.length} packages in src/licences.generated.ts`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}
