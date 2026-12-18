import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Make dist open from file:// : classic script, no crossorigin.
const fileFriendly = (): Plugin => ({
  name: "file-friendly",
  enforce: "post",
  transformIndexHtml: (html) =>
    html
      .replace(/<script type="module" crossorigin/g, "<script defer")
      .replace(/ crossorigin/g, ""),
});

export default defineConfig({
  base: "./",
  plugins: [react(), fileFriendly()],
  build: {
    modulePreload: false,
    rollupOptions: { output: { format: "iife", inlineDynamicImports: true } },
  },
});
