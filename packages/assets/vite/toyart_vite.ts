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
import { toyartProjectHmrPlugin } from "./project_hmr.ts";

/** Options of {@link toyartVite}. */
export interface ToyartViteOptions {
  /** Content Folder relative to the Vite root. Default "content". */
  readonly content?: string;
  /**
   * Ship the in-game editor in production builds (M08 §3.2, PERF-09): defines
   * `import.meta.env.VITE_TOYART_EDITOR` as "true", so the editor's lazy chunk is built. Opening it
   * also needs `createGame({ editor: "ship" })` and the `editor` or `admin` role. Default false: a
   * production build contains no editor code.
   */
  readonly editor?: boolean;
}

/** The Content Folder {@link toyartVite} serves when no `content` option is given. */
export const DEFAULT_CONTENT_FOLDER = "content";

/**
 * Every Vite plugin a Game needs, in order: Deno resolution (`@deno/vite-plugin`, with POSIX
 * paths on Windows), the content plugin (M04), the no-Game-server plugin (M06), the Project
 * Definition hot update (M08 §18, dev server only), the pre-bundle of lazy dependencies (dev server
 * only), the module worker bundling (M11), the lazy message codec (M18 §2.3, builds only) and, with
 * `editor: true`, the editor build flag.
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
    // Dev server: a changed Behavior reaches the running Game without a page reload (EDT-26).
    toyartProjectHmrPlugin(),
    // Dev server: the engine's lazily loaded packages are pre-bundled up front, so neither the first
    // load nor the first F1 reloads the page.
    toyartPrebundlePlugin(),
    // Module workers (the Generation Pool, M11 §7) are bundled with Deno resolution too.
    toyartWorkerPlugin(),
    // Builds: the realtime message codec stays in its lazy chunk (M18 §2.3).
    toyartLazyCodecPlugin(),
    ...(options.editor === true ? [toyartEditorBuildPlugin()] : []),
  ];
}

/**
 * The packages the engine imports lazily (dynamic imports) or that a Game's first page load needs,
 * which the dev server pre-bundles up front ({@link toyartPrebundlePlugin}). `toyart_vite_test.ts`
 * fails when an engine package adds a dynamic import of a package missing here.
 */
export const PREBUNDLED_DEPENDENCIES: readonly string[] = [
  "@dimforge/rapier3d-compat",
  "@msgpack/msgpack",
  "@preact/signals",
  "preact",
  "preact/hooks",
  "preact/jsx-dev-runtime",
  "three/webgpu",
  "three/addons/csm/CSMShadowNode.js",
  "three/addons/libs/meshopt_decoder.module.js",
  "three/addons/loaders/DRACOLoader.js",
  "three/addons/loaders/GLTFLoader.js",
  "three/addons/loaders/KTX2Loader.js",
  "three/addons/tsl/display/BloomNode.js",
  "three/addons/tsl/display/FXAANode.js",
  "three/addons/tsl/display/GTAONode.js",
  "three/addons/tsl/display/GaussianBlurNode.js",
  "three/addons/tsl/display/SMAANode.js",
  "three/addons/utils/SkeletonUtils.js",
];

/**
 * Dev server only: adds {@link PREBUNDLED_DEPENDENCIES} to `optimizeDeps.include`. In a Game the
 * engine is resolved by the Deno plugin, so Vite's dependency scan does not reach the engine's
 * dynamic imports: without this the dev server optimizes Rapier and the post-processing nodes after
 * the first load started (the page reloads and in-flight requests get 504) and Preact on the first
 * F1 (the reload closes the editor that was opening).
 */
export function toyartPrebundlePlugin(): Plugin {
  return {
    name: "toyart-prebundle",
    apply: "serve",
    config: () => ({ optimizeDeps: { include: [...PREBUNDLED_DEPENDENCIES] } }),
  };
}

/**
 * Since M11 (§7): Vite bundles every `new Worker(new URL(..., import.meta.url), { type: "module" })`
 * (the Generation Pool's default worker) in a separate build that does not run the app's plugins.
 * This gives that build ES module output and the Deno resolution of `@toyart/*` and the import
 * map; without it the worker's `@toyart/core` import cannot be resolved and the build fails.
 */
export function toyartWorkerPlugin(): Plugin {
  return {
    name: "toyart-worker",
    config: () => ({ worker: { format: "es", plugins: () => withPosixPaths(deno()) } }),
  };
}

/**
 * Path ends of the modules {@link toyartLazyCodecPlugin} marks free of side effects: the generated
 * realtime message codec of `@toyart/net` (M18 §2.3) and, since M21 (§2.3), modules a package's
 * `mod.ts` re-exports but only lazy code uses: procgen's Mesh Detail, Generation Cache, Toy Rig,
 * Bake Recipe table and error catalog (the Generation Pool and the generators entry use them), the
 * Toy Figure clip keyframes (the figure glue loads them), and render's Style Binding tables (the
 * backend reads them), and since M22 (§2.3) the Input Recording format and checks that
 * `@toyart/input` re-exports (`parseInputRecording`) while the on-demand recording code
 * (`recording_loader.ts`) uses them. Every listed module is data and functions without top-level
 * effects.
 */
export const SIDE_EFFECT_FREE_MODULES: readonly string[] = [
  "/net/src/generated/protocol_codec.g.ts",
  "/procgen/src/mesh/mesh_detail.ts",
  "/procgen/src/mesh/mesh_voxels.ts",
  "/procgen/src/mesh/mesh_curvature.ts",
  "/procgen/src/cache/generation_cache.ts",
  "/procgen/src/figures/toy_rig.ts",
  "/procgen/src/procgen_errors.ts",
  "/procgen/src/bakes/bake_recipes.ts",
  "/animation/src/figures/toy_figure_clips.ts",
  "/animation/src/figures/toy_figure_clip_keys.ts",
  "/animation/src/figures/toy_figure_clip_durations.ts",
  "/animation/src/figures/toy_figure_graph_document.ts",
  "/procgen/src/figures/face_quad.ts",
  "/procgen/src/figures/face_atlas_spec.ts",
  "/procgen/src/figures/toy_figure_spec.ts",
  "/render/src/materials/style_bindings.ts",
  "/render/src/materials/material_bindings.ts",
  "/render/src/materials/unused_channels.ts",
  "/render/src/camera/camera_bindings.ts",
  "/render/src/cutouts/parallax_bindings.ts",
  "/render/src/outline/outline_bindings.ts",
  "/render/src/particles/vfx_bindings.ts",
  "/render/src/post/post_bindings.ts",
  "/render/src/sky/sky_bindings.ts",
  "/input/src/recording/input_recording.ts",
  "/input/src/recording/recording_checks.ts",
  "/input/src/recording/recording_streams.ts",
];

/**
 * Builds only (M18 §2.3): marks {@link SIDE_EFFECT_FREE_MODULES} as free of side effects. The
 * realtime transport loads the message codec with `import()` once a socket opens, and
 * `@toyart/net`'s `mod.ts` re-exports it for Games and tools that encode messages themselves.
 * Rolldown places a module that any eager module imports statically, even only to re-export it, in
 * the eager chunks; a side-effect-free module whose exports no eager code uses is not, so the
 * codec (about 28 kB gzip) stays in its own chunk until a Room is joined.
 */
export function toyartLazyCodecPlugin(): Plugin {
  return {
    name: "toyart-lazy-codec",
    apply: "build",
    transform(code, id) {
      const path = id.replaceAll("\\", "/").split("?")[0];
      if (!SIDE_EFFECT_FREE_MODULES.some((end) => path.endsWith(end))) return null;
      return { code, map: null, moduleSideEffects: false };
    },
  };
}

/**
 * Production builds with the editor (M08 §3.2): `import.meta.env.VITE_TOYART_EDITOR` is "true",
 * so the engine's literal editor gate keeps the dynamic `import("@toyart/editor")` and its chunk.
 */
export function toyartEditorBuildPlugin(): Plugin {
  return {
    name: "toyart-editor-build",
    apply: "build",
    config: () => ({ define: { "import.meta.env.VITE_TOYART_EDITOR": JSON.stringify("true") } }),
  };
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
