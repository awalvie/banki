import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { licences } from "./licences.mjs";

// Make dist open from file:// : classic script, no crossorigin.
const fileFriendly = (): Plugin => ({
  name: "file-friendly",
  enforce: "post",
  transformIndexHtml: (html) =>
    html
      .replace(/<script type="module" crossorigin/g, "<script defer")
      .replace(/ crossorigin/g, ""),
});

/**
 * A second wall behind `cleanCardHtml`: the page may load only its own files, so nothing on a card can reach another
 * host. Only in the build: the dev server needs inline scripts and a web socket.
 * `file:` is for `dist/index.html` opened from disk, where not every browser matches `'self'`. The store worker is a
 * blob: URL (worker-src) that reads its wasm from a data: URL (connect-src, `'wasm-unsafe-eval'`). Stored images and
 * sounds are blob: and data: URLs. Libraries add their own `<style>` tags ('unsafe-inline' for styles only).
 */
const POLICY = [
  "default-src 'self'",
  "script-src 'self' file: 'wasm-unsafe-eval'",
  "style-src 'self' file: 'unsafe-inline'",
  "img-src 'self' file: data: blob:",
  "font-src 'self' file: data:",
  "media-src data: blob:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const contentPolicy = (): Plugin => ({
  name: "content-policy",
  apply: "build",
  transformIndexHtml: (html) => {
    const charset = '<meta charset="utf-8" />';
    if (!html.includes(charset)) throw new Error("content-policy: index.html changed, update vite.config.ts");
    return html.replace(charset, `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${POLICY}" />`);
  },
});

// `x.wasm?inline` becomes a data URL, so no extra file is needed (file:// cannot fetch one).
const inlineWasm = (): Plugin => ({
  name: "inline-wasm",
  enforce: "pre",
  load(id) {
    if (!id.endsWith(".wasm?inline")) return;
    const bytes = readFileSync(id.slice(0, -"?inline".length));
    return `export default "data:application/wasm;base64,${bytes.toString("base64")}";`;
  },
});

// wa-sqlite builds a wasm URL from import.meta.url. We pass the bytes, so cut it out.
// Otherwise vite ships the wasm a second time as a separate file.
const noWasmUrl = (): Plugin => ({
  name: "no-wasm-url",
  enforce: "pre",
  transform(code, id) {
    const m = /wa-sqlite\/dist\/(wa-sqlite(?:-async)?)\.mjs$/.exec(id);
    if (!m) return;
    const url = `new URL("${m[1]}.wasm",import.meta.url)`;
    if (!code.includes(url)) throw new Error("no-wasm-url: wa-sqlite changed, update vite.config.ts");
    return code.replace(url, '({href:""})');
  },
});

// Writes dist/licences.txt: the licence texts of the packages whose files are in the build. The page's own build and
// the store workers' builds each add their modules. The fonts come in through `url()` in CSS, so assets count too.
const licenceFile = (): { main: Plugin; worker: () => Plugin } => {
  const files = new Set<string>();
  const add = (ids: Iterable<string>) => {
    for (const id of ids) files.add(id);
  };
  let root = "";
  return {
    worker: () => ({
      name: "licence-modules",
      buildEnd() {
        add(this.getModuleIds());
      },
    }),
    main: {
      name: "licence-file",
      apply: "build",
      // After Vite's own plugins, so their assets are in the bundle.
      enforce: "post",
      configResolved: (config) => {
        root = config.root;
      },
      generateBundle(_, bundle) {
        add(this.getModuleIds());
        for (const out of Object.values(bundle)) {
          if (out.type === "asset") add(out.originalFileNames.map((name) => resolve(root, name)));
        }
        const { text, names, bare } = licences(files);
        // A dependency that the list misses would ship with no licence.
        const { dependencies } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { dependencies: Record<string, string> };
        const missed = Object.keys(dependencies).filter((name) => !names.includes(name));
        if (missed.length) this.error(`licences: not in licences.txt: ${missed.join(", ")}`);
        for (const name of bare) this.warn(`licences: no licence file: ${name}`);
        // The mark at the start makes a browser read UTF-8, also from file://.
        this.emitFile({ type: "asset", fileName: "licences.txt", source: `\uFEFF${text}` });
      },
    },
  };
};

// Writes dist/sw.js: src/pwa/sw.js with every built file, its hash, and a version made from them.
// SQLite's wasm and the store worker are inside the main script (both inlined), so they are in the list.
const serviceWorker = (): Plugin => {
  let out = "";
  return {
    name: "service-worker",
    apply: "build",
    configResolved: (config) => {
      out = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(out, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
        // Each browser with a service worker reads woff2, so the woff copies stay on the server.
        .filter((path) => path !== "sw.js" && !path.endsWith(".woff"))
        .sort()
        .map((path) => [
          // Some servers redirect index.html to the folder, so keep the page under the folder's address.
          path === "index.html" ? "./" : path,
          `sha256-${createHash("sha256").update(readFileSync(join(out, path))).digest("base64")}`,
        ]);
      const code = readFileSync(resolve(import.meta.dirname, "src/pwa/sw.js"), "utf8");
      const version = createHash("sha256").update(code + JSON.stringify(files)).digest("hex").slice(0, 12);
      writeFileSync(join(out, "sw.js"), `const VERSION = "${version}";\nconst FILES = ${JSON.stringify(files)};\n${code}`);
    },
  };
};

const licence = licenceFile();

export default defineConfig({
  base: "./",
  define: { __VERSION__: JSON.stringify((JSON.parse(readFileSync(join(import.meta.dirname, "package.json"), "utf8")) as { version: string }).version) },
  plugins: [react(), contentPolicy(), fileFriendly(), inlineWasm(), noWasmUrl(), licence.main, serviceWorker()],
  worker: { format: "iife", plugins: () => [inlineWasm(), noWasmUrl(), licence.worker()] },
  build: {
    modulePreload: false,
    rollupOptions: { output: { format: "iife", inlineDynamicImports: true } },
  },
});
