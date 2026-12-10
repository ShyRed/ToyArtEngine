/**
 * Plugin "engine" (M02 contract §10.1, §10.2): Components `playerInput` and `cameraZone`, the glue
 * Systems `engine.cameraControl`, `engine.playerIntent`, `engine.cameraZones`,
 * `engine.levelPortals` (M04 §6.7) and `engine.feelTriggers` (M03 §12.4),
 * plus the browser overlay System `createGame` adds. Its setup binds the late-bound camera-physics
 * seam to the World, registers the `engineCatalog` document format, installs the animator lint
 * (TAE5010) and the content-change wiring (hot reload of the current Level, animator resets); its
 * disposer undoes all of it. The Resource `level` moved to the world Plugin in M04 (wired to the same Tick boundary).
 *
 * Internal module: `createGame` builds one per Game, tests build one to reach the wiring.
 *
 * @module
 */

import {
  type AnySystemDefinition,
  definePlugin,
  defineResource,
  defineSystem,
  type Plugin,
} from "@toyart/core";
import { defaultPhysicsOptions } from "@toyart/physics";
import { stylePresetDocumentFormat } from "@toyart/style";
import type { GameOptionsBase } from "./game_options.ts";
import { cameraControlSystem } from "./glue/camera_control_system.ts";
import { type CameraPhysicsSeam, createCameraPhysicsSeam } from "./glue/camera_physics_seam.ts";
import { CameraZone, createCameraZonesSystem } from "./glue/camera_zones.ts";
import { AssistTarget } from "./touch/assist_target_component.ts";
import { ToyFigure } from "./figures/toy_figure_component.ts";
import { ToyFigureModelsResource } from "./figures/toy_figure_models.ts";
import {
  installToyFigureHooks,
  reserveToyFigureAnimation,
  toyFigureMotionSystem,
  toyFiguresSystem,
} from "./figures/toy_figure_system.ts";
import { TouchTapped } from "./touch/touch_tapped_event.ts";
import { targetAssistAimSystem, targetAssistFaceSystem } from "./touch/target_assist_systems.ts";
import { PageVisibilityChanged } from "./platform/page_visibility_event.ts";
import { StreamedChunk } from "./open_world/streamed_chunk.ts";
import { createOpenWorldSystems } from "./open_world/open_world_systems.ts";
import {
  Recentered,
  type ResolvedFloatingOrigin,
  resolveFloatingOriginOptions,
} from "./open_world/recenter.ts";
import { feelTriggersSystem } from "./glue/feel_triggers_system.ts";
import { levelFellOutSystem } from "./glue/level_fell_out.ts";
import { playerIntentSystem } from "./glue/player_intent_system.ts";
import {
  createLateTickBoundaryScheduler,
  createWorldPlugin,
  type LateTickBoundaryScheduler,
  type LevelDefinition,
} from "@toyart/world";
import { resolveLevelScripts } from "./resolve_options.ts";
import { engineCatalogFormat } from "./catalog/engine_catalog_format.ts";
import { tableFormat } from "./net/table_format.ts";
import { createLevelPortalsSystem } from "./glue/level_portals.ts";
import { installAnimatorLint } from "./glue/animator_lint.ts";
import { installDefaultGrassBenders } from "./grass/default_grass_benders.ts";
import { installLevelWiring } from "./level_wiring.ts";
import { createLevelPrewarm, type LevelPrewarm } from "./level_prewarm.ts";
import { registerEngineWorkQueues } from "./work/engine_work_queues.ts";
import { PlayerInput } from "./player_input.ts";
import {
  createSettingsStore,
  localSettingsStorage,
  memorySettingsStorage,
  type SettingsStorage,
  type SettingsStore,
  type SettingsStoreInternal,
} from "./settings/settings_store.ts";
import { type ConsoleCommands, createConsoleCommands } from "./dev/console/console_commands.ts";
import type { NetClient } from "@toyart/net";
import { createGameNetClient } from "./net/net_glue.ts";
import { createHotLevelScripts, type HotLevelScripts } from "./hot/hot_level_scripts.ts";
import { watchStyleDocuments } from "./glue/style_documents.ts";
import {
  createGenerationSystems,
  installGenerationWiring,
  loadGeneration,
} from "./generation/generation_wiring.ts";
import { isDevBuild } from "./build_flags.ts";
import { AudioGlue } from "./audio/audio_wiring.ts";
import { LocalCoopGlue } from "./local_coop/local_coop_glue.ts";
import { GameLinkResource } from "./game_link.ts";
import { resolveLocalPlayersOptions } from "./local_coop/local_players_options.ts";

declare module "@toyart/core" {
  interface ResourceTypes {
    settings: SettingsStore;
    consoleCommands: ConsoleCommands;
    /** The Game server client (M06 §13.2); null when `account.enabled` is false. */
    net: NetClient | null;
  }
}

const ENGINE_PLUGIN_DOC =
  "Engine wiring: playerInput, Camera Zones, Level requests, the glue between Actions, cameras and Character Controllers, and the debug overlay (browser Games).";

/** What one Game's engine Plugin is wired to; created before the Simulation (and the World) exists. */
export interface EngineWiring {
  /** Passed to createRenderPlugin; bound to the World in the Plugin's setup, unbound by its disposer. */
  readonly cameraPhysics: CameraPhysicsSeam;
  /** Level requests queue here; createGame attaches the Simulation (its afterTick) once it exists. */
  readonly tickBoundary: LateTickBoundaryScheduler;
  /** Renderer prewarm after Level loads (M03 §11.4); the browser handle attaches the renderer. */
  readonly prewarm: LevelPrewarm;
  /** Code Levels by name (`createGame({ levels })`): portals and `toyart.loadLevel` may name them. */
  readonly levels: Readonly<Record<string, LevelDefinition>>;
  /** Where the `settings` Resource stores Local Settings (M05 §13.2). */
  readonly settings: { readonly storage: SettingsStorage; readonly key: string };
  /** The `net` Resource's client (M06 §13.2), or null when disabled. */
  readonly net: NetClient | null;
  /** The Project's Level Scripts, hot-replaceable in browser dev builds (M08 §18). */
  readonly hotScripts: HotLevelScripts;
  /** Checked `createGame({ floatingOrigin })` (M13 §6.2; TAE9024 when invalid). */
  readonly floatingOrigin: ResolvedFloatingOrigin;
  /** M14 §16: the audio glue (loader, lazy runtime, Systems, settings targets, captions). */
  readonly audio: AudioGlue;
  /** M20 §12: the local co-op glue (checked options, Systems, the lazy runtime). */
  readonly localCoop: LocalCoopGlue;
}

/** The settings storage of a Game: `options.settings.storage`, else local in browsers, memory headless. */
function resolveSettings(
  options: GameOptionsBase,
  kind: "browser" | "headless",
): EngineWiring["settings"] {
  const choice = options.settings?.storage ?? (kind === "browser" ? "local" : "memory");
  const storage = choice === "local"
    ? localSettingsStorage()
    : choice === "memory"
    ? memorySettingsStorage()
    : choice;
  const key = options.settings?.key ?? `toyart.${options.project?.name ?? "game"}.settings`;
  return { storage, key };
}

/** The seam (blocking layers from `options.physics`) and the late Tick-boundary scheduler of one Game. */
export function createEngineWiring(
  options: GameOptionsBase,
  kind: "browser" | "headless" = "headless",
): EngineWiring {
  const cameraPhysics = createCameraPhysicsSeam(
    options.physics?.cameraBlockingLayers ?? defaultPhysicsOptions.cameraBlockingLayers,
  );
  return {
    localCoop: new LocalCoopGlue(
      resolveLocalPlayersOptions(options.project?.localPlayers, options.localPlayers),
      cameraPhysics,
      options.multiplayer?.playerPrefab ?? options.project?.multiplayer?.playerPrefab ?? null,
    ),
    floatingOrigin: resolveFloatingOriginOptions(options.floatingOrigin),
    audio: new AudioGlue(kind),
    settings: resolveSettings(options, kind),
    net: createGameNetClient(options, kind),
    cameraPhysics,
    tickBoundary: createLateTickBoundaryScheduler(),
    prewarm: createLevelPrewarm(),
    levels: options.levels ?? {},
    hotScripts: createHotLevelScripts(
      options.project?.levelScripts,
      kind === "browser" && isDevBuild(),
    ),
  };
}

/**
 * Plugin "world" for one Game: Level requests on the wiring's Tick boundary, the renderer prewarm
 * after every Level load, and the project's and options' Level Scripts.
 */
export function createWorldPluginFor(wiring: EngineWiring, options: GameOptionsBase): Plugin {
  return createWorldPlugin({
    tickBoundary: wiring.tickBoundary,
    onLevelLoaded: wiring.prewarm.levelLoaded,
    levelScripts: resolveLevelScripts(options, wiring.hotScripts.scripts),
  });
}

/** System `engine.settingsSave`: writes pending Local Settings at most once per Frame (M05 §13.2). */
const settingsSaveSystem = defineSystem({
  phase: "postRender",
  doc: "Writes changed Local Settings to storage, at most once per Frame (after the UI flush).",
  after: ["ui.flush"],
  run(world) {
    (world.resource("settings") as SettingsStoreInternal).flushToStorage();
  },
});

/** Plugin "engine" for one Game, with `extraSystems` (the browser overlay) after the glue Systems. */
export function createEnginePlugin(
  wiring: EngineWiring,
  extraSystems: Readonly<Record<string, AnySystemDefinition>> = {},
): Plugin {
  const SettingsResource = defineResource("settings", {
    doc: "The Player's Local Settings (a settings Data Document in localStorage, M05 §13).",
    create: () => createSettingsStore(wiring.settings),
  });
  const ConsoleCommandsResource = defineResource("consoleCommands", {
    doc: "The Console Commands registry behind game.commands and the dev console (M05 §15.1).",
    create: (world) => createConsoleCommands(world),
  });
  const NetResource = defineResource("net", {
    doc:
      "The Game server client behind game.net: Accounts, authenticated HTTP and the Account settings (M06 §13); null when disabled.",
    create: () => wiring.net,
  });
  return definePlugin({
    name: "engine",
    doc: ENGINE_PLUGIN_DOC,
    // M18 §6, §12.6: the Assist Target Component, touch taps and page visibility.
    components: [PlayerInput, CameraZone, StreamedChunk, AssistTarget, ToyFigure],
    events: [Recentered, TouchTapped, PageVisibilityChanged],
    // M16 §2.2: the internal gameLink Resource (createGame fills it with the Game handle).
    // M21 §15.2: the generated Toy Figures render draws.
    resources: [
      SettingsResource,
      ConsoleCommandsResource,
      NetResource,
      GameLinkResource,
      ToyFigureModelsResource,
    ],
    systems: {
      cameraControl: cameraControlSystem,
      playerIntent: playerIntentSystem,
      // M18 §12.6: Target Assist auto-face (tick); sticky aim is registered last.
      targetAssistFace: targetAssistFaceSystem,
      cameraZones: createCameraZonesSystem(),
      levelPortals: createLevelPortalsSystem(wiring.levels),
      feelTriggers: feelTriggersSystem,
      levelFellOut: levelFellOutSystem,
      // M21 §15.2, §15.3: Toy Figure generation and the graph params from characterState.
      toyFigures: toyFiguresSystem,
      toyFigureMotion: toyFigureMotionSystem,
      // M11 §12.4: runtime colliders of painted Kit Pieces.
      ...createGenerationSystems(),
      // M13 §6.2, §8: Recenters, Open World streaming and the stall hold.
      ...createOpenWorldSystems(wiring.floatingOrigin),
      // M14 §16.3: impacts, and in browser Games the Listener pose and Sound Cue Indicators.
      ...wiring.audio.systems(),
      // M20 §12.3: local co-op (only with localPlayers.max > 1).
      ...wiring.localCoop.systems(),
      ...extraSystems,
      // After every other postTick System so the earlier systems keep their order (M18 §12.6).
      targetAssistAim: targetAssistAimSystem,
      settingsSave: settingsSaveSystem,
    },
    setup(world) {
      let unwatchStyles = () => {};
      if (world.registry.resources().some((resource) => resource.name === "assets")) {
        const assets = world.resource("assets");
        assets.formats.register(engineCatalogFormat);
        // M08 §15.1: Style Presets saved by the editor ("data.style-<name>").
        assets.formats.register(stylePresetDocumentFormat);
        // M10 §13.3: data tables (`table.*`, `content/tables/*.table.json`).
        assets.formats.register(tableFormat);
        // M08 §15.1: saved Style Presets (data.style-*) are registered again when they change.
        if (world.registry.resources().some((resource) => resource.name === "style")) {
          unwatchStyles = watchStyleDocuments(assets, world.resource("style").registry);
        }
      }
      wiring.cameraPhysics.bind(world);
      const removeLint = installAnimatorLint(world);
      // M21 §12.1: Characters part the grass.
      const removeGrassBenders = installDefaultGrassBenders(world);
      reserveToyFigureAnimation(world);
      const removeFigureHooks = installToyFigureHooks(world);
      const content = installLevelWiring(world);
      // M11 §12.2: Project Recipes follow manifest changes.
      const unwatchRecipes = installGenerationWiring(world);
      // M14 §4.4, §14.4: the audio Asset loader and the caption route.
      const uninstallAudio = wiring.audio.install(world);
      const detachLocalCoop = wiring.localCoop.attach(world);
      // M24 §3.4: the Level warm-up, Toy Figure and Open World Chunk Work Queues.
      const unregisterWork = registerEngineWorkQueues(world, wiring.prewarm);
      return () => {
        unregisterWork();
        detachLocalCoop();
        uninstallAudio();
        unwatchStyles();
        unwatchRecipes();
        wiring.cameraPhysics.unbind();
        removeLint();
        removeGrassBenders();
        removeFigureHooks();
        content.dispose();
      };
    },
    // M11 §2, §12: the generation code (procgen's and the engine's) loads through import().
    // M14 §16.1: the audio runtime loads the same way, but nothing waits for it.
    async load(world) {
      wiring.audio.startRuntime(world);
      await loadGeneration(world);
    },
  });
}
