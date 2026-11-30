/**
 * Vite config for the sandbox app. Runs under Deno (`deno task dev` / `deno task build`).
 *
 * `VITE_TOYART_AUTOMATION=true` in the environment makes a production build honor `?automation=1`
 * and `?debug=1` (the e2e build sets it; owner decision in §8.5 of the M01 contract).
 *
 * `toyartVite()` (M07 §7.1) is every plugin a Game needs: the Deno plugin (resolves the workspace's
 * `@toyart/*` packages and import-map entries), `toyartContentPlugin` (M04 §10.9: serves `content/`
 * at `/content/` in dev with hot reload, so a changed Level, Prefab, Animation Graph, mesh or
 * texture reaches the running page without a reload, and copies the committed manifest plus every
 * file it lists into `dist/content/` on build) and the no-Game-server plugin for Vite alone.
 *
 * App-local `.tsx` (the Preact Controls Screen, M05 §14) needs Preact as its JSX import source twice:
 * `oxc` for the build and the dev transform, and `optimizeDeps.rolldownOptions` for
 * the dev server's dependency scan, which otherwise fails on `react/jsx-runtime` and silently
 * turns pre-bundling off (`e2e/dev_server.e2e.ts` fails on that log line).
 */
import { defineConfig } from "vite";
import { toyartVite } from "@toyart/engine/vite";

/** JSX of app-local `.tsx` files compiles against Preact (`@toyart/engine/preact`). */
const PREACT_JSX = { importSource: "preact" } as const;

/** The Preact modules the dev server pre-bundles up front (see `optimizeDeps.include`). */
const PREACT_DEPENDENCIES = ["preact", "preact/hooks", "@preact/signals"];

export default defineConfig({
  plugins: toyartVite(),
  oxc: { jsx: PREACT_JSX },
  optimizeDeps: {
    rolldownOptions: { transform: { jsx: PREACT_JSX } },
    // Reached only through dynamic imports of workspace modules (the Controls Screen and the dev
    // panels), which the dependency scan does not follow: without this the first lazy load in dev
    // optimizes them late and reloads the page.
    include: PREACT_DEPENDENCIES,
  },
  // Keep the dependency cache inside the (git-ignored) root node_modules folder.
  cacheDir: "../../node_modules/.vite/sandbox",
  server: {
    // The C# dev host proxies to this port (see server/hosts/ToyArtEngine.DevHost).
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    // Rapier (inlined WASM, about 4.3 MB) and three.js's WebGPU build (about 1.1 MB) each load
    // through a dynamic import into their own chunk (M02 contract §0.1, ADR 0028).
    chunkSizeWarningLimit: 4500,
  },
});
