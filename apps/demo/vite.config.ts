/**
 * Vite config for the demo game. Runs under Deno (`deno task dev:demo` / `deno task build`), the
 * same shape as the sandbox (apps/sandbox/vite.config.ts) on port 5174.
 *
 * `VITE_TOYART_AUTOMATION=true` in the environment makes a production build honor `?automation=1`
 * and `?debug=1` (the demo e2e build sets it).
 *
 * `toyartContentPlugin` (M04 §10.9, from the public subpath `@toyart/engine/vite`) serves
 * `content/` at `/content/` in dev with hot reload (a saved Level, Prefab or Animation Graph
 * reaches the running Game without a page reload) and copies the committed manifest plus every
 * file it lists into `dist/content/` on build.
 */
import { defineConfig, type Plugin } from "vite";
import deno from "@deno/vite-plugin";
import { toyartContentPlugin, toyartNoGameServerPlugin } from "@toyart/engine/vite";

/** A Windows path with backslashes, e.g. "C:\\repo\\packages\\core\\mod.ts". */
const WINDOWS_PATH = /^[A-Za-z]:\\/;

/**
 * Temporary tool workaround, not part of making a Game: remove it once @deno/vite-plugin returns
 * POSIX paths on Windows (check on every upgrade of the plugin; it is pinned in the root deno.json).
 *
 * @deno/vite-plugin 2.0.4 hands workspace files back as Windows paths with backslashes, while Vite
 * resolves relative imports with forward slashes. A module reached both ways (`@toyart/engine` and a
 * relative path into the same package) is then bundled twice on Windows: two copies of core, each
 * with its own logger and error classes, so `instanceof` checks and log capture break. Normalizing
 * the separators of plain paths keeps one copy. Deno-loaded modules (`\0deno::` ids) are left
 * alone. On macOS and Linux it changes nothing. The sandbox config carries the same function.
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
  plugins: [
    withPosixPaths(deno()),
    toyartContentPlugin({ root: "content" }),
    // Vite alone (dev:vite, vite preview) has no Game server: the session restore finds no session.
    toyartNoGameServerPlugin(),
  ],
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
