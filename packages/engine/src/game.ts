/**
 * Game handles (CORE-15, CORE-16): what `createGame` returns, browser and headless.
 *
 * @module
 */

import type {
  DebugDraw,
  EventBus,
  FrameReport,
  HashWorldOptions,
  Logger,
  RegistryView,
  SeededRandom,
  TimeControl,
  WorkQueues,
  World,
} from "@toyart/core";
import type { GameInput, Haptics } from "@toyart/input";
import type { PhysicsWorld } from "@toyart/physics";
import type { Renderer } from "@toyart/render";
import type { GeneratorRegistry } from "@toyart/procgen";
import type { GenerationFacade } from "./generation/generation_facade.ts";
import type { GameFigures } from "./figures/figure_portrait.ts";
import type { GameCriticalFacade } from "./critical/critical_facade.ts";
import type { GameOpenWorldFacade } from "./open_world/open_world_types.ts";
import type { GameAssetBundles } from "./open_world/asset_bundles.ts";
import type { StyleState } from "@toyart/style";
import type { ToyArtAutomation } from "./automation.ts";
import type { EditorControl } from "./editor/editor_control.ts";
import type { UiRuntime } from "@toyart/ui";
import type { SettingsStore } from "./settings/settings_store.ts";
import type { ConsoleCommands } from "./dev/console/console_commands.ts";
import type { AssetRegistry } from "@toyart/assets";
import type { AudioApi } from "@toyart/audio";
import type { NetClient } from "@toyart/net";
import type { GameActions, GameTables } from "./net/game_actions.ts";
import type { GameRoom } from "./net/game_room.ts";
import type { LocalPlayersApi } from "./local_coop/local_players_api.ts";
import type { PlatformService } from "./platform/platform_service.ts";
import type { GameProfiler } from "./profiling/game_profiler.ts";
import type { TargetAssist } from "./touch/target_assist.ts";
import type { FrameRateControl } from "./frame_rate/frame_rate_controller.ts";
import type {
  DumpWorldOptions,
  LevelRequestOptions,
  LevelSource,
  WorldDumpDocument,
} from "@toyart/world";

export type { GameInput } from "@toyart/input";

/** Lifecycle state of a Game. */
export type GameState = "created" | "running" | "stopped";

/** What every Game has, browser or headless. */
export interface GameBase {
  readonly world: World;
  readonly registry: RegistryView;
  /** Resource "time": read, setScale, pause, resume. */
  readonly time: TimeControl;
  /** Read input and inject Actions/Axes. */
  readonly input: GameInput;
  /** Resource "style". */
  readonly style: StyleState;
  /** world.events. */
  readonly events: EventBus;
  /** new SeededRandom(deriveSeed(seed, "game")). */
  readonly random: SeededRandom;
  /** Logger, category "game". */
  readonly log: Logger;
  /**
   * The automation API once loaded, else null (also installed as window.__toyart in browser Games
   * when enabled). Was `ToyArtAutomation` (M04–M21). Browser Games with automation on load it
   * during start(); every other Game on the first {@link GameBase.loadAutomation} (M24 §5.1).
   */
  readonly automation: ToyArtAutomation | null;
  /**
   * Loads the automation code (a lazy entry, M24 §5.1) once and returns the object; later calls
   * return the same object. Usable before start().
   */
  loadAutomation(): Promise<ToyArtAutomation>;
  /** Resource "physics". */
  readonly physics: PhysicsWorld;
  /** Resource "haptics". */
  readonly haptics: Haptics;
  /**
   * The Local Players of this device (M20 §12.2): the `localPlayers` Resource (slot 0 alone while
   * `localPlayers.max` is 1) plus each slot's HUD panel, Player Character and change listeners.
   */
  readonly localPlayers: LocalPlayersApi;
  /** Resource "generators": the Cosmetic Generators (shipped plus createGame({ generators })). */
  readonly generators: GeneratorRegistry;
  /**
   * Procedural generation (M11 §12.3): the Recipe library, `run(recipe)` through the Generation
   * Pool, `whenIdle()` until generated content is applied, and `stats()`.
   */
  readonly generation: GenerationFacade;
  /**
   * Toy Figures (M22 §15.2): `portrait(entity)`, a head-and-shoulders PNG object URL of an
   * Entity's Toy Figure (`""` headless; TAE9053 without a `toyFigure`).
   */
  readonly figures: GameFigures;
  /**
   * Critical Data (M12 §13.5): the Level's decoded Critical Data, terrain heights, spawn points,
   * `whenReady()` until its colliders exist, the editor's `preview()` and `stats()`.
   */
  readonly critical: GameCriticalFacade;
  /**
   * The Open World (M13 §8.6): Streaming Rings, Chunk states, teleports, building and sculpting
   * through the built-in edit actions, and `stats()`. Inactive (`active: false`) outside Open World Rooms.
   */
  readonly openWorld: GameOpenWorldFacade;
  /**
   * Resource "assets": the Asset registry (M04 §10.5). Since M13 (§9) also `loadBundle(bundle,
   * priority)`: loads a bundle of Assets with the Game's one `AssetLoadQueue`.
   */
  readonly assets: AssetRegistry & GameAssetBundles;
  /**
   * Resource "audio" (M14 §16.2): plays Sound References (`audio.*`, `sfx.*`, `feel.*`), the mixer,
   * music, SFX Presets and captions. Audio starts on the first click or key press; headless Games
   * (and `createGame({ audio: false })`) report `state` "unavailable" and `play` returns 0.
   */
  readonly audio: AudioApi;
  /** Resource "ui": Overlay Slots, Bound Values, Screens, theme, localization, Glyphs (M05). */
  readonly ui: UiRuntime;
  /** Resource "settings": the Player's Local Settings (M05 §13). */
  readonly settings: SettingsStore;
  /** Resource "consoleCommands": the Console Command registry (M05 §15.1). */
  readonly commands: ConsoleCommands;
  /**
   * Resource "net": the Game server client (Accounts, authenticated HTTP, the Account settings;
   * M06 §13), or null when `account.enabled` is false (the headless default).
   */
  readonly net: NetClient | null;
  /**
   * The Game's Room (M09 §11.2): status, the joined Room, the realtime client and the join methods.
   * Status "offline" without realtime (`multiplayer.mode` "off", no Game server, headless default).
   */
  readonly room: GameRoom;
  /** Game Actions, Game events and Game error texts (M10 §13.2); calls reject with TAE8111 offline. */
  readonly actions: GameActions;
  /** The Game's data tables (M10 §13.3). */
  readonly tables: GameTables;
  /**
   * Platform services (CORE-17, M18 §6): the Capability Report, the display rate, fullscreen,
   * orientation lock and auto-pause while the page is hidden. Headless: every capability false/null.
   */
  readonly platform: PlatformService;
  /** Per-System timings and the profile report (DEV-10, M18 §5.2); off by default. */
  readonly profiler: GameProfiler;
  /**
   * The Work Queue Registry (QA-24, M24 §3.3; Resource "workQueues"): every named source of
   * asynchronous engine work, `pendingWork()` and `settle()`.
   */
  readonly work: WorkQueues;
  /** Sticky aim and auto-face toward `assistTarget` Entities (INP-16, M18 §12.6). */
  readonly targetAssist: TargetAssist;
  /** hashWorld(world, options) (core §3.5 of the M02 contract): the State Hash. */
  stateHash(options?: HashWorldOptions): number;
  readonly state: GameState;
  /**
   * Browser: create the renderer while every Plugin's load runs (Rapier), then mount, attach
   * devices, load options.level and start the loop. Headless: await every Plugin's load, then load
   * options.level. A rejected load rolls start() back and rethrows that Plugin's error unchanged
   * (physics: TAE6002).
   */
  start(): Promise<void>;
  /**
   * Stop the loop, detach devices, dispose GPU resources, run Plugin disposers. Later calls throw
   * TAE9003. Called from a System (a "quit" key), the stop finishes when the running step()/advance()
   * returns: the clock is paused at once, so that Frame runs no further catch-up Ticks.
   */
  stop(): void;
  /**
   * Advance exactly `ticks` Ticks (default 1, any safe integer >= 0; TAE1104 otherwise), synchronously.
   * Runs the `input` phase once, then the Ticks, then the frame phases once with `alpha` 1; resets the
   * accumulator. Works while paused and at time scale 0 (and does not change either). Throws TAE1110
   * inside a phase. Full rule: docs/architecture/m01-runtime-api.md §3.9 "Stepping contract".
   */
  step(ticks?: number): void;
  /** One Frame with this real delta in seconds, through the accumulator (tests of catch-up and time scale). */
  advance(realDeltaSeconds: number): FrameReport;
  /**
   * Code Level, Level document or Asset ID; resolves when the Level is live (M04 §6.6). For a code
   * Level: validate (TAE1001, TAE1003, TAE1114), despawn every Entity, reset physics, set the
   * Level's Perspective, spawn its entities, run its setup and settle physics, so queries and
   * Character Controllers see it from its first Tick (synchronously inside the call). Outside phases
   * only (TAE1110); from gameplay use the `level` Resource's `request` (Tick boundary).
   */
  loadLevel(level: LevelSource, options?: LevelRequestOptions): Promise<void>;
  /** World dump (DEV-16, M04 §5.5): a JSON-safe `worldDump` document. */
  dumpWorld(options?: DumpWorldOptions): WorldDumpDocument;
  setSystemEnabled(name: string, enabled: boolean): void;
  /**
   * The resolved System order as a text table (phase, position, System, Plugin, after/before); also
   * `simulation.describeSchedule()` and `__toyart.systems()`. It returns the text (log it yourself)
   * and has no timings.
   */
  printSystems(): string;
}
/** A Game without DOM, renderer, devices or loop. */
export interface HeadlessGame extends GameBase {
  readonly kind: "headless";
  /**
   * Runs exactly `ticks` Ticks (default 1) like step(), but awaits `level.ready` whenever a Level
   * switch holds Ticks at a boundary, then continues. Rejects with the load error. Use it for
   * headless routes that cross portals; the Tick sequence equals the browser's.
   */
  stepAsync(ticks?: number): Promise<void>;
}
/** A Game in a browser page. */
export interface BrowserGame extends GameBase {
  readonly kind: "browser";
  /** The renderer: backend, canvas, stats and capture. Exists from creation; draws after start(). */
  readonly renderer: Renderer;
  /**
   * `overlay`: the F3 profiler panel is open (setting it opens/closes it; since M22 it lives in
   * the Tool Dock of dev and automation builds and starts closed). `physics` mirrors
   * physics.debugView (F4 toggles it when `debug` is on). `wireframe` (since M05, DEV-20):
   * wireframe on every toy material. `draw`: debug drawing.
   */
  readonly debug: {
    overlay: boolean;
    physics: boolean;
    wireframe: boolean;
    readonly draw: DebugDraw;
  };
  /**
   * The in-game editor (M08 §3.3): F1 or `open()` enters Edit Mode, loading the editor chunk on
   * first use; `available` says whether the policy and the build allow it.
   */
  readonly editor: EditorControl;
  /** The Frame Rate Cap and the loop's current target (REN-31, M18 §7). */
  readonly frameRate: FrameRateControl;
  /** Same as `editor.open()` (kept from M01): TAE9002 when the editor is not available. */
  openEditor(): Promise<void>;
}
/** Any Game. */
export type Game = BrowserGame | HeadlessGame;
