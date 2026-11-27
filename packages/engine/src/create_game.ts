/**
 * `createGame` (CORE-15, CORE-16): resolves options, collects Plugins, creates the Simulation and
 * returns a Game handle synchronously (§8.3 of docs/architecture/m01-runtime-api.md).
 *
 * Option resolution lives in `resolve_options.ts`, the handles in `game_handle.ts` (shared part and
 * headless) and `browser_game_handle.ts`.
 *
 * @module
 */

import {
  createSimulation,
  definePlugin,
  defineSystem,
  getLogger,
  type Plugin,
  type Simulation,
} from "@toyart/core";
import { createRenderPlugin } from "@toyart/render";
import { BrowserGameHandle } from "./browser_game_handle.ts";
import type { DebugOverlay } from "./dev/debug_overlay.ts";
import type { BrowserGame, HeadlessGame } from "./game.ts";
import { HeadlessGameHandle } from "./game_handle.ts";
import type { BrowserGameOptions, HeadlessGameOptions } from "./game_options.ts";
import { createLogBook, type LogBook } from "./log_book.ts";
import {
  applyLogLevels,
  collectPlugins,
  resolveBrowserOptions,
  resolveCommon,
  type ResolvedCommon,
} from "./resolve_options.ts";

/** Create a headless Game: no DOM, renderer, devices or loop. */
export function createGame(options: HeadlessGameOptions): HeadlessGame;
/** Create a browser Game: canvas, Overlay, devices and the animation-frame loop after start(). */
export function createGame(options: BrowserGameOptions): BrowserGame;
export function createGame(
  options: HeadlessGameOptions | BrowserGameOptions,
): HeadlessGame | BrowserGame {
  return options.headless === true ? createHeadlessGame(options) : createBrowserGame(options);
}

const engineLog = getLogger("engine");
const ENGINE_PLUGIN_DOC = "Engine wiring: the debug overlay (browser Games).";

/** createSimulation with a log book that is released again if creation throws. */
function createSimulationWithLogs(
  plugins: Plugin[],
  common: ResolvedCommon,
  debugDraw: boolean,
): { simulation: Simulation; logBook: LogBook } {
  const logBook = createLogBook();
  try {
    const simulation = createSimulation({ ...common.simulation, plugins, debugDraw });
    return { simulation, logBook };
  } catch (error) {
    logBook.dispose();
    throw error;
  }
}

function createHeadlessGame(options: HeadlessGameOptions): HeadlessGame {
  const common = resolveCommon(options, {
    validate: true,
    onSystemError: "throw",
    log: { "*": "warn" },
  }, {});
  applyLogLevels(common.log);
  const renderPlugin = createRenderPlugin({
    mode: "headless",
    perspective: options.perspective ?? "full3d",
  });
  const enginePlugin = definePlugin({ name: "engine", doc: ENGINE_PLUGIN_DOC });
  const plugins = collectPlugins(options, renderPlugin, enginePlugin, "none");
  const { simulation, logBook } = createSimulationWithLogs(plugins, common, false);
  return new HeadlessGameHandle(simulation, logBook, options.level);
}

function createBrowserGame(options: BrowserGameOptions): BrowserGame {
  const resolved = resolveBrowserOptions(options);
  if (options.startLevel !== undefined) {
    engineLog.debug("startLevel is reserved until M04 and ignored", {
      startLevel: options.startLevel,
    });
  }
  applyLogLevels(resolved.common.log);
  const renderPlugin = createRenderPlugin({
    mode: "browser",
    renderer: resolved.renderer,
    quality: resolved.quality,
    perspective: options.perspective ?? "full3d",
  });
  const overlayRef: { current: DebugOverlay | null } = { current: null };
  const enginePlugin = definePlugin({
    name: "engine",
    doc: ENGINE_PLUGIN_DOC,
    systems: {
      overlay: defineSystem({
        phase: "postRender",
        doc: "Refreshes the debug overlay panel (at most 4 DOM writes per second).",
        run: () => overlayRef.current?.update(),
      }),
    },
  });
  const plugins = collectPlugins(options, renderPlugin, enginePlugin, "browser");
  const { simulation, logBook } = createSimulationWithLogs(
    plugins,
    resolved.common,
    resolved.debug,
  );
  return new BrowserGameHandle(simulation, logBook, options, resolved, renderPlugin, overlayRef);
}
