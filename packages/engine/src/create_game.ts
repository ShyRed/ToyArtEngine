/**
 * `createGame` (CORE-15, CORE-16): resolves options, collects Plugins, creates the Simulation and
 * returns a Game handle synchronously (§8.3 of docs/architecture/m01-runtime-api.md).
 *
 * Option resolution lives in `resolve_options.ts`, the engine Plugin and its wiring (camera-physics
 * seam, Level requests, Local Settings, Console Commands) in `engine_plugin.ts`, the handles in
 * `game_handle.ts` (shared part and headless) and `browser_game_handle.ts`. Before the handle is
 * returned the settings store is attached (M05 §13.2: stored choices apply before the first Frame)
 * and, behind the literal dev gate of §15.2, the built-in Console Commands are registered.
 *
 * @module
 */

import { createSimulation, defineSystem, type Plugin, type Simulation } from "@toyart/core";
import { createRenderPlugin, type Renderer } from "@toyart/render";
import { BrowserGameHandle } from "./browser_game_handle.ts";
import type { DebugOverlay } from "./dev/debug_overlay.ts";
import type { BrowserGame, HeadlessGame } from "./game.ts";
import { HeadlessGameHandle } from "./game_handle.ts";
import type { AccountOptions, BrowserGameOptions, HeadlessGameOptions } from "./game_options.ts";
import { installNetGlue } from "./net/net_glue.ts";
import { pageInviteLocation, removeJoinFromPageFragment } from "./net/invite_link.ts";
import {
  createRealtimeGlue,
  effectiveNetFragment,
  type NetFragment,
  type RealtimeGlue,
} from "./net/realtime_glue.ts";
import { devToolsAllowed } from "./build_flags.ts";
import {
  createEnginePlugin,
  createEngineWiring,
  createWorldPluginFor,
  type EngineWiring,
} from "./engine_plugin.ts";
import { installLevelStepGuard } from "./glue/level_step_guard.ts";
import { createLogBook, type LogBook } from "./log_book.ts";
import { registerBuiltinCommands } from "./dev/console/builtin_commands.ts";
import { registerAudioCommands } from "./audio/audio_console.ts";
import { registerMusicCommands } from "./audio/music_console.ts";
import { registerLocalCoopCommands } from "./local_coop/local_console.ts";
import type { ConsoleCommands } from "./dev/console/console_commands.ts";
import type { SettingsStoreInternal } from "./settings/settings_store.ts";
import { assertFrameRateCap } from "./frame_rate/frame_rate_controller.ts";
import {
  resolveTargetAssistOptions,
  type TargetAssistOptions,
  type TargetAssistState,
} from "./touch/target_assist.ts";
import {
  applyLogLevels,
  collectPlugins,
  containerDocument,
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
  // M18 §7, §12.6: TAE9047 and TAE9048 before anything is created.
  resolveTargetAssistOptions(options.targetAssist ?? {}, TARGET_ASSIST_SITE);
  if (options.headless !== true) {
    assertFrameRateCap(options.frameRateCap ?? "auto", "createGame({ frameRateCap })");
  }
  return options.headless === true ? createHeadlessGame(options) : createBrowserGame(options);
}

/** Where TAE9048 says a `targetAssist` option came from. */
const TARGET_ASSIST_SITE = "createGame({ targetAssist })";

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
  const wiring = createEngineWiring(options, "headless");
  const renderPlugin = createRenderPlugin({
    mode: "headless",
    cameraPhysics: wiring.cameraPhysics,
  });
  const enginePlugin = createEnginePlugin(wiring);
  const worldPlugin = createWorldPluginFor(wiring, options);
  const plugins = collectPlugins(options, renderPlugin, worldPlugin, enginePlugin, "none");
  const realtime = createRealtimeGlue(options, "headless", wiring.net, {
    webSocket: options.net?.webSocket,
    realtime: options.net?.realtime,
    levels: options.levels,
  });
  if (realtime !== null) plugins.push(realtime.plugin);
  const { simulation, logBook } = createSimulationWithLogs(plugins, common, false);
  wiring.tickBoundary.attach(simulation);
  installLevelStepGuard(simulation); // TAE7305 while a Level switch holds Ticks (M04 §6.6)
  attachGameServices(simulation, wiring, undefined, false, options.account, realtime, NO_FRAGMENT);
  return linkGame(
    new HeadlessGameHandle(
      simulation,
      logBook,
      resolveStartLevel(options),
      wiring.levels,
      options.project?.name ?? null,
      options.devices?.getGamepads === undefined
        ? {}
        : { getGamepads: options.devices.getGamepads },
    ),
    options.targetAssist,
  );
}

function createBrowserGame(options: BrowserGameOptions): BrowserGame {
  const resolved = resolveBrowserOptions(options);
  resolveStartLevel(options); // TAE9011 before anything is created
  applyLogLevels(resolved.common.log);
  const wiring = createEngineWiring(options, "browser");
  const renderPlugin = createRenderPlugin({
    mode: "browser",
    renderer: resolved.renderer,
    quality: resolved.quality,
    cameraPhysics: wiring.cameraPhysics,
  });
  // quality: "auto" (or ?quality=auto) runs the step-down monitor (M03 §8.7).
  if (renderPlugin.renderer !== undefined) renderPlugin.renderer.autoQuality = resolved.autoQuality;
  wiring.audio.setRenderer(renderPlugin.renderer); // M14 §16.3: Quality and the camera's view
  const overlayRef: { current: DebugOverlay | null } = { current: null };
  const enginePlugin = createEnginePlugin(wiring, {
    overlay: defineSystem({
      phase: "postRender",
      doc:
        "Refreshes the debug overlay panel (at most 4 DOM writes per second) and starts the renderer prewarm after a Level load.",
      // M05 §16.2: the edge lives on the browser-only System, so headless schedules resolve.
      before: ["ui.flush"],
      run: () => {
        overlayRef.current?.update();
        wiring.prewarm.frameRendered();
      },
    }),
  });
  // ?style replaces the style option and keeps styleOverrides (M03 §12.2).
  const styled = resolved.style === undefined ? options : { ...options, style: resolved.style };
  const worldPlugin = createWorldPluginFor(wiring, options);
  const plugins = collectPlugins(
    styled,
    renderPlugin,
    worldPlugin,
    enginePlugin,
    "browser",
    containerDocument(options.container),
  );
  const fragment = pageFragment();
  const realtime = createRealtimeGlue(options, "browser", wiring.net, {
    fragment,
    levels: options.levels,
    location: () => pageInviteLocation(),
    joinCodeUsed: () => removeJoinFromPageFragment(),
  });
  if (realtime !== null) plugins.push(realtime.plugin);
  const { simulation, logBook } = createSimulationWithLogs(
    plugins,
    resolved.common,
    resolved.debug,
  );
  wiring.tickBoundary.attach(simulation);
  installLevelStepGuard(simulation);
  // Settings drive reduced motion now (M05 §13.2): the store pushes the M03 "reduceMotion" layer.
  attachGameServices(
    simulation,
    wiring,
    renderPlugin.renderer,
    resolved.qualityFromUrl,
    options.account,
    realtime,
    fragment,
  );
  return linkGame(
    new BrowserGameHandle(
      simulation,
      logBook,
      options,
      resolved,
      renderPlugin,
      overlayRef,
      wiring.prewarm,
      wiring.hotScripts,
    ),
    options.targetAssist,
  );
}

/** Fills the internal `gameLink` Resource with the new handle (M16 §2.2) and returns it. */
function linkGame<G extends HeadlessGame | BrowserGame>(
  game: G,
  targetAssist: TargetAssistOptions | undefined,
): G {
  if (targetAssist !== undefined) {
    (game.targetAssist as TargetAssistState).configure(targetAssist, TARGET_ASSIST_SITE);
  }
  game.world.resource("gameLink").game = game;
  return game;
}

/**
 * Attaches the `settings` Resource to the Game (M05 §13.2: locale, theme, quality, Bindings,
 * haptics, reduced motion and the rest apply before the first Frame; write-back starts), wires
 * `game.net` to it (M06 §13.3: session restore in start(), the settings mirror) and registers the
 * built-in Console Commands behind the literal dev gate (§15.2).
 */
function attachGameServices(
  simulation: Simulation,
  wiring: EngineWiring,
  renderer: Renderer | undefined,
  qualityFromUrl: boolean,
  account: AccountOptions | undefined,
  realtime: RealtimeGlue | null,
  fragment: NetFragment,
): void {
  const world = simulation.world;
  const settings = world.resource("settings") as SettingsStoreInternal;
  settings.attach({
    ui: world.resource("ui"),
    input: world.resource("input"),
    haptics: world.resource("haptics"),
    style: world.resource("style"),
    renderer,
    qualityFromUrl,
    // M18 §3: Game Speed, Jump Assist, and (once createGame linked the handle) aim assist, the
    // frame rate cap and the Room status.
    time: world.resource("time"),
    physics: world.resource("physics"),
    gameLink: world.resource("gameLink"),
    localPlayers: world.resource("localPlayers"), // Hold to Toggle on slots 1–3 (M20)
    // M14 §15: Bus volumes and mono, subtitles and Sound Cue Indicators (when audio is available).
    ...wiring.audio.settingsTargets(world),
  });
  const net = world.resource("net");
  if (net !== null) {
    installNetGlue(world, net, settings, account, undefined, { tabGuest: fragment.tabGuest });
  }
  realtime?.attach(world); // M09 §11: game.room and start-up after start()
  registerDevCommands(world.resource("consoleCommands"));
}

/** No URL fragment: headless Games and pages without one. */
const NO_FRAGMENT: NetFragment = /* @__PURE__ */ Object.freeze({ tabGuest: false, joinCode: null });

/**
 * The page's URL fragment for the net glue (M09 §11.1, §12): `#join=CODE` always, `#tab-guest`
 * only in dev and automation builds (a production build ignores it).
 */
function pageFragment(): NetFragment {
  const hash = (globalThis as { location?: { hash?: string } }).location?.hash ?? "";
  return effectiveNetFragment(hash, devToolsAllowed());
}

/**
 * The built-in Console Commands, in dev and automation builds and under Deno; a plain production
 * build folds the gate to false and drops the command module (§15.2, I13).
 */
function registerDevCommands(commands: ConsoleCommands): void {
  // @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
  if (import.meta.env?.DEV !== false || import.meta.env?.VITE_TOYART_AUTOMATION === "true") {
    registerBuiltinCommands(commands);
    registerAudioCommands(commands); // M14 §16.5
    registerMusicCommands(commands); // M15 §11.4
    registerLocalCoopCommands(commands); // M20 §12.5
  }
}
