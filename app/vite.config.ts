import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

// Make dist open from file:// : classic script, no crossorigin.
const fileFriendly = (): Plugin => ({
  name: "file-friendly",
  enforce: "post",
  transformIndexHtml: (html) =>
    html
      .replace(/<script type="module" crossorigin/g, "<script defer")
      .replace(/ crossorigin/g, ""),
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

export default defineConfig({
  base: "./",
  define: { __VERSION__: JSON.stringify((JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version) },
  plugins: [react(), fileFriendly(), inlineWasm(), noWasmUrl()],
  worker: { format: "iife", plugins: () => [inlineWasm(), noWasmUrl()] },
  build: {
    modulePreload: false,
    rollupOptions: { output: { format: "iife", inlineDynamicImports: true } },
  },
});
