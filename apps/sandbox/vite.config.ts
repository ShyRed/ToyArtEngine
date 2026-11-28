/**
 * Vite config for the sandbox app. Runs under Deno (`deno task dev` / `deno task build`).
 * The Deno plugin resolves the workspace's `@toyart/*` packages and import-map entries.
 *
 * `VITE_TOYART_AUTOMATION=true` in the environment makes a production build honor `?automation=1`
 * and `?debug=1` (the e2e build sets it; owner decision in §8.5 of the M01 contract).
 *
 * `toyartContentPlugin` (M04 §10.9) serves `content/` at `/content/` in dev with hot reload (a
 * changed Level, Prefab, Animation Graph, mesh or texture reaches the running page without a reload)
 * and copies the committed manifest plus every file it lists into `dist/content/` on build.
 */
import { defineConfig, type Plugin } from "vite";
import deno from "@deno/vite-plugin";
import { toyartContentPlugin } from "@toyart/engine/vite";

/** A Windows path with backslashes, e.g. "C:\\repo\\packages\\core\\mod.ts". */
const WINDOWS_PATH = /^[A-Za-z]:\\/;

/**
 * @deno/vite-plugin 2.0.4 hands workspace files back as Windows paths with backslashes, while Vite
 * resolves relative imports with forward slashes. A module reached both ways (`@toyart/core` and
 * `./src/...`) was then bundled twice on Windows: two copies of core, each with its own logger and
 * error classes. Normalizing the separators of plain paths keeps one copy. Deno-loaded modules
 * (`\0deno::` ids) are left alone.
 */
function withPosixPaths(plugins: Plugin[]): Plugin[] {
  return plugins.map((plugin) => {
    const resolveId = plugin.resolveId;
    if (typeof resolveId !== "function") return plugin;
    const original = resolveId as (this: unknown, ...args: unknown[]) => unknown;
    return {
      ...plugin,
      async resolveId(this: unknown, ...args: unknown[]) {
        const result = await original.apply(this, args);
        if (typeof result === "string" && WINDOWS_PATH.test(result)) {
          return result.replaceAll("\\", "/");
        }
        if (result !== null && typeof result === "object" && "id" in result) {
          const id = (result as { id: unknown }).id;
          if (typeof id === "string" && WINDOWS_PATH.test(id)) {
            return { ...result, id: id.replaceAll("\\", "/") };
          }
        }
        return result;
      },
    } as Plugin;
  });
}

export default defineConfig({
  plugins: [withPosixPaths(deno()), toyartContentPlugin({ root: "content" })],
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
