/**
 * `toyartVite` (M07 §7.1): the Vite plugin list every Game's `vite.config.ts` needs, so no Game
 * copies plugin wiring. Deno/Vite side only, like the rest of `@toyart/assets/vite`.
 *
 * @module
 */

import deno from "@deno/vite-plugin";
import type { Plugin } from "vite";
import { toyartContentPlugin } from "./content_plugin.ts";
import { toyartNoGameServerPlugin } from "./no_game_server_plugin.ts";

/** Options of {@link toyartVite}. */
export interface ToyartViteOptions {
  /** Content Folder relative to the Vite root. Default "content". */
  readonly content?: string;
}

/** The Content Folder {@link toyartVite} serves when no `content` option is given. */
export const DEFAULT_CONTENT_FOLDER = "content";

/**
 * Every Vite plugin a Game needs, in order: Deno resolution (`@deno/vite-plugin`, with POSIX
 * paths on Windows), the content plugin (M04) and the no-Game-server plugin (M06).
 *
 * A Game's `vite.config.ts` imports it from `@toyart/engine/vite` and passes the list as is:
 * `defineConfig({ plugins: toyartVite() })`.
 */
export function toyartVite(options: ToyartViteOptions = {}): Plugin[] {
  return [
    ...withPosixPaths(deno()),
    // Serves the Content Folder at /content/ in dev (hot reload) and copies it into dist/ on build.
    toyartContentPlugin({ root: options.content ?? DEFAULT_CONTENT_FOLDER }),
    // Vite alone (dev:vite, vite preview) has no Game server: the session restore finds no session.
    toyartNoGameServerPlugin(),
  ];
}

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
 * alone. On macOS and Linux it changes nothing.
 *
 * Internal (exported for tests; not re-exported by `@toyart/engine/vite`).
 */
export function withPosixPaths(plugins: readonly Plugin[]): Plugin[] {
  return plugins.map((plugin) => {
    const resolveId = plugin.resolveId;
    if (typeof resolveId !== "function") return plugin;
    const original = resolveId as (this: unknown, ...args: unknown[]) => unknown;
    return {
      ...plugin,
      async resolveId(this: unknown, ...args: unknown[]) {
        return posixResolution(await original.apply(this, args));
      },
    } as Plugin;
  });
}

/** A `resolveId` result with the separators of a Windows path made forward slashes. */
function posixResolution(result: unknown): unknown {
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
}
