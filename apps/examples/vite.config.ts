/**
 * Vite config of the examples app (M16 contract §21). Runs under Deno (`deno task dev:examples` /
 * `deno task build`), the same shape as the demo (apps/demo/vite.config.ts) on port 5175.
 *
 * `VITE_TOYART_AUTOMATION=true` in the environment makes a production build honor `?automation=1`
 * (the e2e build sets it). `toyartVite()` is every plugin a Game needs (Deno resolution, the
 * content plugin and the no-Game-server plugin for Vite alone).
 */
import { defineConfig } from "vite";
import { toyartVite } from "@toyart/engine/vite";

export default defineConfig({
  plugins: toyartVite(),
  // Keep the dependency cache inside the (git-ignored) root node_modules folder.
  cacheDir: "../../node_modules/.vite/examples",
  server: {
    port: 5175,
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
