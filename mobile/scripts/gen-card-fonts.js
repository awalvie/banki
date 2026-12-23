// The card face is a web page inside the app. Metro does not pack the files behind a `url()` in its CSS, so the fonts
// would be missing from the app. This writes the same @font-face rules with the font inside them.
const fs = require("node:fs");
const path = require("node:path");

const modules = path.resolve(__dirname, "../node_modules");
const out = path.resolve(__dirname, "../src/card-fonts.generated.css");

const SHEETS = ["@fontsource/gabarito/800.css", "@fontsource/onest/400.css", "@fontsource/stix-two-math/400.css", "temml/dist/Temml-Local.css"];

/** The rules of one stylesheet of a package, each with its woff2 file as a data URL. */
function inline(sheet) {
  const file = path.join(modules, sheet);
  const rules = fs.readFileSync(file, "utf8").match(/@font-face\s*{[^}]*}/g) ?? [];
  if (!rules.length) throw new Error(`No font in ${sheet}.`);
  return rules.map((rule) => {
    const [, woff2] = /url\(\s*['"]?([^'")]+\.woff2)['"]?\s*\)/.exec(rule) ?? [];
    if (!woff2) throw new Error(`No woff2 file in ${sheet}.`);
    const data = fs.readFileSync(path.resolve(path.dirname(file), woff2)).toString("base64");
    return rule.replace(/src:[^;}]+/, `src: url(data:font/woff2;base64,${data}) format("woff2")`);
  });
}

module.exports = function writeCardFonts() {
  const css = SHEETS.flatMap(inline).join("\n");
  if (!fs.existsSync(out) || fs.readFileSync(out, "utf8") !== css) fs.writeFileSync(out, css);
};

// The licence texts of the app (gen-licences.mjs) need the packages of these fonts.
module.exports.SHEETS = SHEETS;
