/**
 * `@toyart/assets/vite`: the Vite content plugin (AST-09, M04 §10.9). Deno/Vite side only: imported
 * by `vite.config.ts` files (through `@toyart/engine/vite`), never part of a browser bundle.
 *
 * @module
 */

import type { Plugin, ResolvedConfig } from "vite";
import { collectBuildContent } from "./build_content.ts";
import { joinPath, normalizeBase, relativeToRoot } from "./content_paths.ts";
import {
  attachDevContent,
  type ContentRequest,
  type ContentResponse,
} from "./dev_content_server.ts";

/** Options of {@link toyartContentPlugin}. */
export interface ToyartContentPluginOptions {
  /** Content root relative to the Vite root ("content"). */
  readonly root: string;
  /** URL prefix (default "/content/"). */
  readonly base?: string;
}

/**
 * Dev: serves `<base>assets.manifest.json` as the live manifest (committed manifest + every document
 * found under root, hashed on the fly, so documents need no import run in dev) and `<base><file>` for
 * every manifest file; watches root (server.watcher) and sends
 * `server.ws.send({ type: "custom", event: CONTENT_CHANGED_EVENT, data: ContentChange })` for every
 * changed document, imported file or manifest; returns [] from handleHotUpdate for content files
 * (never a page reload). Never serves `source/` or `*.asset.json`. Build: emits the committed manifest and every listed file under
 * `dist/<base>`; never `source/`.
 */
export function toyartContentPlugin(options: ToyartContentPluginOptions): Plugin {
  const base = normalizeBase(options.base ?? "/content/");
  let rootDir = "";
  let command: ResolvedConfig["command"] = "serve";
  let devBase = base;
  return {
    name: "toyart-content",
    configResolved(config) {
      rootDir = joinPath(config.root, options.root);
      command = config.command;
      devBase = devContentBase(config.base, base);
    },
    configureServer(server) {
      attachDevContent({
        rootDir,
        // Plugin middlewares run before Vite strips its `base`, so requests keep that prefix.
        base: devBase,
        watch(onFile) {
          server.watcher.add(rootDir);
          server.watcher.on("add", onFile);
          server.watcher.on("change", onFile);
          server.watcher.on("unlink", onFile);
        },
        send: (payload) => server.ws.send(payload),
        use: (middleware) => {
          server.middlewares.use((request, response, next) =>
            middleware(
              request as unknown as ContentRequest,
              response as unknown as ContentResponse,
              () => next(),
            )
          );
        },
        warn: (message) => server.config.logger.warn(message),
      });
    },
    handleHotUpdate(context) {
      return relativeToRoot(rootDir, context.file) === null ? undefined : [];
    },
    async generateBundle() {
      if (command !== "build") return;
      const prefix = base.slice(1); // "content/"
      for (const { file, source } of await collectBuildContent(rootDir)) {
        this.emitFile({ type: "asset", fileName: `${prefix}${file}`, source });
      }
    },
  };
}

/**
 * The URL prefix the dev server sees for content: Vite's `base` ("/game/") plus the plugin's base
 * ("/content/") gives "/game/content/". A relative or missing Vite base serves from "/".
 */
export function devContentBase(viteBase: string | undefined, base: string): string {
  const prefix = viteBase !== undefined && viteBase.startsWith("/") ? viteBase : "/";
  return normalizeBase(`${prefix.replace(/\/+$/, "")}${base}`);
}

// The other Vite plugin of a Project's vite.config.ts (M06 §13.3): the session restore without a Game server.
export { toyartNoGameServerPlugin } from "./no_game_server_plugin.ts";

// Every plugin a Game's vite.config.ts needs, in one call (M07 §7.1).
export { toyartVite, type ToyartViteOptions } from "./toyart_vite.ts";
