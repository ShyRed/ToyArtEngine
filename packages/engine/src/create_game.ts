/**
 * `createGame` (CORE-15, CORE-16): resolves options, collects Plugins, creates the Simulation and
 * returns a Game handle synchronously (§8.3 of docs/architecture/m01-runtime-api.md).
 *
 * Option resolution lives in `resolve_options.ts`, the engine Plugin and its wiring (camera-physics
 * seam, Level requests) in `engine_plugin.ts`, the handles in `game_handle.ts` (shared part and
 * headless) and `browser_game_handle.ts`.
 *
 * @module
 */

import { createSimulation, defineSystem, type Plugin, type Simulation } from "@toyart/core";
import { createRenderPlugin } from "@toyart/render";
import { BrowserGameHandle } from "./browser_game_handle.ts";
import type { DebugOverlay } from "./dev/debug_overlay.ts";
import type { BrowserGame, HeadlessGame } from "./game.ts";
import { HeadlessGameHandle } from "./game_handle.ts";
import type { BrowserGameOptions, HeadlessGameOptions } from "./game_options.ts";
import { createEnginePlugin, createEngineWiring, createWorldPluginFor } from "./engine_plugin.ts";
import { applyReducedMotion } from "./glue/reduce_motion.ts";
import { installLevelStepGuard } from "./glue/level_step_guard.ts";
import { createLogBook, type LogBook } from "./log_book.ts";
import {
  applyLogLevels,
  collectPlugins,
  resolveBrowserOptions,
  resolveCommon,
  type ResolvedCommon,
  resolveStartLevel,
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
  const wiring = createEngineWiring(options);
  const renderPlugin = createRenderPlugin({
    mode: "headless",
    cameraPhysics: wiring.cameraPhysics,
  });
  const enginePlugin = createEnginePlugin(wiring);
  const worldPlugin = createWorldPluginFor(wiring, options);
  const plugins = collectPlugins(options, renderPlugin, worldPlugin, enginePlugin, "none");
  const { simulation, logBook } = createSimulationWithLogs(plugins, common, false);
  wiring.tickBoundary.attach(simulation);
  installLevelStepGuard(simulation); // TAE7305 while a Level switch holds Ticks (M04 §6.6)
  return new HeadlessGameHandle(simulation, logBook, resolveStartLevel(options), wiring.levels);
}

function createBrowserGame(options: BrowserGameOptions): BrowserGame {
  const resolved = resolveBrowserOptions(options);
  resolveStartLevel(options); // TAE9011 before anything is created
  applyLogLevels(resolved.common.log);
  const wiring = createEngineWiring(options);
  const renderPlugin = createRenderPlugin({
    mode: "browser",
    renderer: resolved.renderer,
    quality: resolved.quality,
    cameraPhysics: wiring.cameraPhysics,
  });
  // quality: "auto" (or ?quality=auto) runs the step-down monitor (M03 §8.7).
  if (renderPlugin.renderer !== undefined) renderPlugin.renderer.autoQuality = resolved.autoQuality;
  const overlayRef: { current: DebugOverlay | null } = { current: null };
  const enginePlugin = createEnginePlugin(wiring, {
    overlay: defineSystem({
      phase: "postRender",
      doc:
        "Refreshes the debug overlay panel (at most 4 DOM writes per second) and starts the renderer prewarm after a Level load.",
      run: () => {
        overlayRef.current?.update();
        wiring.prewarm.frameRendered();
      },
    }),
  });
  // ?style replaces the style option and keeps styleOverrides (M03 §12.2).
  const styled = resolved.style === undefined ? options : { ...options, style: resolved.style };
  const worldPlugin = createWorldPluginFor(wiring, options);
  const plugins = collectPlugins(styled, renderPlugin, worldPlugin, enginePlugin, "browser");
  const { simulation, logBook } = createSimulationWithLogs(
    plugins,
    resolved.common,
    resolved.debug,
  );
  wiring.tickBoundary.attach(simulation);
  installLevelStepGuard(simulation);
  applyReducedMotion(simulation.world.resource("style")); // M03 §11.7
  return new BrowserGameHandle(
    simulation,
    logBook,
    options,
    resolved,
    renderPlugin,
    overlayRef,
    wiring.prewarm,
  );
}
