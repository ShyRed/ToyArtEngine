/**
 * Vite config for the demo game. Runs under Deno (`deno task dev:demo` / `deno task build`), the
 * same shape as the sandbox (apps/sandbox/vite.config.ts) on port 5174.
 *
 * `VITE_TOYART_AUTOMATION=true` in the environment makes a production build honor `?automation=1`
 * and `?debug=1` (the demo e2e build sets it).
 *
 * `toyartVite()` (M07 §7.1, from the public subpath `@toyart/engine/vite`) is every plugin a Game
 * needs: Deno resolution, the content plugin (serves `content/` at `/content/` in dev with hot
 * reload, so a saved Level, Prefab or Animation Graph reaches the running Game without a page
 * reload, and copies the committed manifest plus every file it lists into `dist/content/` on
 * build) and the no-Game-server plugin for Vite alone.
 */
import { defineConfig } from "vite";
import { toyartVite } from "@toyart/engine/vite";

export default defineConfig({
  plugins: toyartVite(),
  // Keep the dependency cache inside the (git-ignored) root node_modules folder.
  cacheDir: "../../node_modules/.vite/demo",
  server: {
    port: 5174,
    strictPort: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    // The Rapier compat chunk is about 4,333 kB raw (inlined WASM); physics loads it with a dynamic import.
    chunkSizeWarningLimit: 4500,
  },
});
