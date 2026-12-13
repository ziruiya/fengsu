import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Every target browser reads woff2; dropping the woff fallback roughly halves the font CSS and the files shipped.
const woff2Only: Plugin = {
  name: "fontsource-woff2-only",
  enforce: "pre",
  transform(code, id) {
    if (!id.includes("@fontsource") || !id.endsWith(".css")) return;
    return code.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, "");
  },
};

// base "./" so dist/ can be opened from any static path (hash routing, no server rewrites).
export default defineConfig({
  base: "./",
  plugins: [woff2Only, react()],
  server: { port: 4304 },
  build: { target: "es2022", chunkSizeWarningLimit: 600 },
});
