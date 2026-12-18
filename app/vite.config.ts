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

export default defineConfig({
  base: "./",
  plugins: [react(), fileFriendly(), inlineWasm()],
  worker: { format: "iife", plugins: () => [inlineWasm()] },
  build: {
    modulePreload: false,
    rollupOptions: { output: { format: "iife", inlineDynamicImports: true } },
  },
});
