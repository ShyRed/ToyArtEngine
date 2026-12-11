/**
 * The Game handles `createGame` returns (§8.3 of docs/architecture/m01-runtime-api.md): what both
 * kinds of Game share, and the headless Game.
 *
 * The browser Game lives in `browser_game_handle.ts`.
 *
 * Internal module.
 *
 * @module
 */

import {
  coreErrors,
  type EventBus,
  type FrameReport,
  getLogger,
  hashWorld,
  type HashWorldOptions,
  isToyArtError,
  type Logger,
  type RegistryView,
  type SeededRandom,
  type Simulation,
  type TimeControl,
  type WorkQueues,
  type World,
} from "@toyart/core";
import { attachSlot0Gamepads, type GameInput, getGameInput, type Haptics } from "@toyart/input";
import type { AudioApi } from "@toyart/audio";
import type { PhysicsWorld } from "@toyart/physics";
import type { Renderer } from "@toyart/render";
import type { GeneratorRegistry } from "@toyart/procgen";
import type { StyleState } from "@toyart/style";
import type { AutomationHost, ToyArtAutomation } from "./automation.ts";
import { engineErrors } from "./engine_errors.ts";
import type { GameBase, GameState, HeadlessGame } from "./game.ts";
import type { LocalCoopDevices } from "./local_coop/local_coop_types.ts";
import { type AssetRegistry, type AssetRegistrySeams, assetRegistrySeams } from "@toyart/assets";
import {
  dumpWorld,
  type DumpWorldOptions,
  isLevelDefinition,
  type LevelDefinition,
  type LevelRequestOptions,
  type LevelSource,
  loadLevel,
  type WorldDumpDocument,
} from "@toyart/world";
import type { LogBook } from "./log_book.ts";
import { type UiRuntime, uiRuntimeInternal } from "@toyart/ui";
import type { SettingsStore, SettingsStoreInternal } from "./settings/settings_store.ts";
import type { ConsoleCommands, ConsoleCommandsInternal } from "./dev/console/console_commands.ts";
import type { NetClient } from "@toyart/net";
import { netGlueOf } from "./net/net_glue.ts";
import { type GameActions, type GameTables, offlineGameActions } from "./net/game_actions.ts";
import { type GameRoom, offlineGameRoom } from "./net/game_room.ts";
import { createGameTables } from "./net/game_tables.ts";
import { realtimeGlueOf } from "./net/realtime_glue.ts";
import { type UploadsManifestWatch, watchUploadsManifest } from "./net/uploads_manifest.ts";
import { registerStyleDocuments } from "./glue/style_documents.ts";
import { registerProjectRecipesOf } from "./generation/generation_wiring.ts";
import {
  createGenerationFacade,
  type GenerationFacadeInternal,
} from "./generation/generation_facade.ts";
import type { GenerationLoadReport } from "./generation/load_report.ts";
import {
  createLazyGameFigures,
  defaultGameFiguresLoader,
  type GameFigures,
  type GameFiguresInternal,
} from "./figures/game_figures.ts";
import { createCriticalFacade, type GameCriticalFacade } from "./critical/critical_facade.ts";
import { createOpenWorldFacade } from "./open_world/open_world_facade.ts";
import { type GameAssetBundles, withAssetBundles } from "./open_world/asset_bundles.ts";
import type { GameOpenWorldFacade } from "./open_world/open_world_types.ts";
import type { EditorControlInternal } from "./editor/editor_control.ts";
import { type LocalCoopGlue, localCoopGlueOf } from "./local_coop/local_coop_glue.ts";
import { type LocalPlayersApi, LocalPlayersFacade } from "./local_coop/local_players_api.ts";
import {
  createPlatformService,
  type PlatformEnvironment,
  type PlatformServiceState,
} from "./platform/platform_service.ts";
import { createGameProfiler, type GameProfiler } from "./profiling/game_profiler.ts";
import { TargetAssistState } from "./touch/target_assist.ts";

/** What both kinds of Game share: lifecycle, stepping, Levels and automation. */
export abstract class GameHandle implements GameBase {
  readonly world: World;
  readonly registry: RegistryView;
  readonly time: TimeControl;
  readonly input: GameInput;
  readonly style: StyleState;
  readonly events: EventBus;
  readonly random: SeededRandom;
  readonly log: Logger = getLogger("game");
  readonly physics: PhysicsWorld;
  readonly haptics: Haptics;
  readonly localPlayers: LocalPlayersApi;
  readonly generators: GeneratorRegistry;
  readonly generation: GenerationFacadeInternal;
  readonly figures: GameFigures;
  /** `figures` with its dispose: stopping the Game revokes the portrait URLs. */
  readonly #figures: GameFiguresInternal;
  readonly critical: GameCriticalFacade;
  readonly openWorld: GameOpenWorldFacade;
  readonly assets: AssetRegistry & GameAssetBundles;
  readonly audio: AudioApi;
  readonly ui: UiRuntime;
  readonly settings: SettingsStore;
  readonly commands: ConsoleCommands;
  readonly net: NetClient | null;
  readonly room: GameRoom;
  readonly actions: GameActions;
  readonly tables: GameTables;
  readonly platform: PlatformServiceState;
  readonly profiler: GameProfiler;
  readonly work: WorkQueues;
  readonly targetAssist: TargetAssistState;

  protected readonly simulation: Simulation;
  protected readonly logBook: LogBook;
  protected readonly level: LevelSource | undefined;
  /** End-of-Frame disposal and the dev content channel of the registry (M04 §10.5). */
  protected readonly assetSeams: AssetRegistrySeams;
  #state: GameState = "created";
  #startCalled = false;
  #ready = false;
  /** stop() was called inside a phase; it finishes when the running step()/advance() returns. */
  #stopRequested = false;
  /** The Project Definition's name: the documents and uploads API's project id (M08), or null. */
  readonly #projectId: string | null;
  /** The uploads manifest watcher (M08 §14.2), from start() while a Game server is present. */
  #uploads: UploadsManifestWatch | null = null;
  /** What the automation object reads; it is created from the lazy entry (M24 §5.1). */
  readonly #automationHost: AutomationHost;
  #automation: ToyArtAutomation | null = null;
  #automationLoad: Promise<ToyArtAutomation> | null = null;

  constructor(
    simulation: Simulation,
    logBook: LogBook,
    level: LevelSource | undefined,
    renderer: Renderer | undefined,
    levels: Readonly<Record<string, LevelDefinition>> = {},
    projectId: string | null = null,
  ) {
    this.#projectId = projectId;
    this.simulation = simulation;
    this.logBook = logBook;
    this.level = level;
    this.world = simulation.world;
    this.registry = simulation.registry;
    this.time = simulation.time;
    this.input = getGameInput(this.world);
    this.style = this.world.resource("style");
    this.events = this.world.events;
    this.random = simulation.random;
    this.physics = this.world.resource("physics");
    this.haptics = this.world.resource("haptics");
    this.localPlayers = new LocalPlayersFacade(this.world, this.localCoop);
    this.generators = this.world.resource("generators");
    this.generation = createGenerationFacade(this.world);
    // M22 §2.3: the portrait code loads with the first portrait.
    this.#figures = createLazyGameFigures(defaultGameFiguresLoader(this.world, renderer));
    this.figures = this.#figures;
    this.critical = createCriticalFacade(this.world);
    this.openWorld = createOpenWorldFacade(this.world);
    this.assets = withAssetBundles(this.world.resource("assets"));
    this.assetSeams = assetRegistrySeams(this.assets);
    this.audio = this.world.resource("audio");
    this.ui = this.world.resource("ui");
    this.settings = this.world.resource("settings");
    this.commands = this.world.resource("consoleCommands");
    this.net = this.world.resource("net");
    this.room = realtimeGlueOf(this.world)?.room ?? offlineGameRoom();
    this.actions = realtimeGlueOf(this.world)?.actions ??
      offlineGameActions(() => this.ui.localization);
    this.tables = createGameTables(this.assets);
    // M18 §6: browser Games read the page's capabilities; headless Games have none.
    this.platform = createPlatformService(
      renderer === undefined ? null : globalThis as unknown as PlatformEnvironment,
    );
    this.profiler = createGameProfiler(simulation.profiler, renderer);
    this.work = this.world.resource("workQueues");
    this.targetAssist = new TargetAssistState(() => this.input.device === "touch", this.world);
    (this.commands as ConsoleCommandsInternal).attachGame(this);
    this.#automationHost = {
      game: this,
      renderer,
      levels,
      isReady: () => this.#ready,
      editor: () => this.editorControl(),
      assertUsable: (method) => this.assertUsable(method),
      logBook,
      firstPlayableMs: () => this.firstPlayableMs(),
      activity: () => this.automationActivity(),
      generationLoadReport: () => this.generationLoadReport(),
    };
  }

  /** The automation object once {@link loadAutomation} finished, else null (M24 §5.1). */
  get automation(): ToyArtAutomation | null {
    return this.#automation;
  }

  /** Loads the lazy automation entry once; a failed load (a lost chunk) may be retried. */
  loadAutomation(): Promise<ToyArtAutomation> {
    this.#automationLoad ??= import("./automation/load_automation.ts").then(
      (entry) => {
        this.#automation ??= entry.createAutomation(this.#automationHost);
        return this.#automation;
      },
      (error: unknown) => {
        this.#automationLoad = null;
        throw error;
      },
    );
    return this.#automationLoad;
  }

  get state(): GameState {
    return this.#state;
  }

  async start(): Promise<void> {
    this.assertUsable("start()");
    if (this.#startCalled) throw engineErrors.gameAlreadyStarted({ state: this.#state });
    this.#startCalled = true;
    // M06 §13.3: the session restore runs alongside the Plugin loads; startPlatform awaits it
    // (bounded by restoreTimeoutMs) right before the first Frame.
    netGlueOf(this.world)?.beginRestore();
    // M20 §12.1: the co-op runtime loads alongside the Plugin loads (only with max > 1).
    this.localCoop.beginLoad();
    // M08 §14.2: the uploads manifest merges once an Account is signed in (the restore included).
    if (this.net !== null && this.#projectId !== null && this.#uploads === null) {
      this.#uploads = watchUploadsManifest(this.assets, this.net, this.#projectId);
    }
    try {
      await this.startPlatform();
    } catch (error) {
      if (this.#state !== "stopped") {
        this.localCoop.uninstall();
        this.rollBackStart();
        this.#startCalled = false; // a failed start (missing container, no backend) may be retried
      }
      throw error;
    }
    if (this.#state === "stopped") return; // stop() was called while starting
    this.#state = "running";
    this.#ready = true;
    // M09 §11.3: realtime starts once the first Level is loaded and the restore has answered.
    const outcome = netGlueOf(this.world)?.restoreOutcome() ?? Promise.resolve("skipped" as const);
    realtimeGlueOf(this.world)?.begin(outcome);
  }

  /**
   * Outside phases: stops at once. Inside a phase (a System such as "press Escape to quit", or a
   * query hook) the Simulation cannot be disposed (TAE1110), so the stop is recorded, the clock is
   * paused (the running Frame runs no further catch-up Ticks) and the stop finishes as soon as the
   * step()/advance() that ran the System returns.
   */
  stop(): void {
    this.assertUsable("stop()");
    if (this.world.phase !== null) {
      this.#stopRequested = true;
      this.time.pause();
      return;
    }
    this.#finishStop();
  }

  step(ticks?: number): void {
    this.assertUsable("step()");
    try {
      this.simulation.step(ticks);
      this.assetSeams.endFrame(); // AST-10: released Assets are disposed at the end of the Frame
    } finally {
      this.finishRequestedStop();
    }
  }

  advance(realDeltaSeconds: number): FrameReport {
    this.assertUsable("advance()");
    try {
      const report = this.simulation.advance(realDeltaSeconds);
      this.assetSeams.endFrame();
      return report;
    } finally {
      this.finishRequestedStop();
    }
  }

  loadLevel(level: LevelSource, options: LevelRequestOptions = {}): Promise<void> {
    try {
      this.assertUsable("loadLevel()");
      if (!isLevelDefinition(level)) {
        // Documents and Asset IDs: request (resolve, preload, Tick hold) and wait until live (§6.6).
        const control = this.world.resource("level");
        control.request(level, options);
        return control.ready;
      }
      loadLevel(this.world, level, options.spawnPoint);
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error);
    }
  }

  dumpWorld(options?: DumpWorldOptions): WorldDumpDocument {
    this.assertUsable("dumpWorld()");
    return dumpWorld(this.world, options);
  }

  stateHash(options?: HashWorldOptions): number {
    this.assertUsable("stateHash()");
    return hashWorld(this.world, options);
  }

  setSystemEnabled(name: string, enabled: boolean): void {
    this.assertUsable("setSystemEnabled()");
    this.simulation.setSystemEnabled(name, enabled);
  }

  /** An automation call happened (M18 §7: browser Games leave idle Edit Mode). */
  protected automationActivity(): void {}

  /** ms from navigation start to the first playable Frame (M18 §5.2); browser Games measure it. */
  protected firstPlayableMs(): number | null {
    return null;
  }

  /** The generation load report of the last Level load (M21 §18.1); browser Games record it. */
  protected generationLoadReport(): GenerationLoadReport | null {
    return null;
  }

  printSystems(): string {
    this.assertUsable("printSystems()");
    return this.simulation.describeSchedule();
  }

  /** The local co-op glue of this Game (M20 §12). */
  protected get localCoop(): LocalCoopGlue {
    const glue = localCoopGlueOf(this.world);
    if (glue === undefined) {
      throw new Error("the engine Plugin did not attach the local co-op glue");
    }
    return glue;
  }

  /** The in-game editor of this Game (browser Games override it); null without one. */
  protected editorControl(): EditorControlInternal | null {
    return null;
  }

  /** TAE9003 once stopped. */
  protected assertUsable(method: string): void {
    if (this.#state === "stopped") throw engineErrors.gameStopped({ method });
  }

  /** True once stop() ran (also while start() is still awaiting). */
  protected get isStopped(): boolean {
    return this.#state === "stopped";
  }

  /**
   * Finish a stop() that a System requested, once the phase it ran in is over. Called after every
   * step()/advance(), including the browser loop's Frames.
   */
  protected finishRequestedStop(): void {
    if (!this.#stopRequested || this.#state === "stopped" || this.world.phase !== null) return;
    this.#finishStop();
  }

  /**
   * Loads options.level, if any (with physics reset and settle, M02 contract §10.3), then feeds the
   * loading screen: Level loads after start() show it, the start-up load never does (M05 §12.5).
   */
  protected async loadInitialLevel(): Promise<void> {
    // M08 §15.1, §14.2: saved Style Presets and a running uploads merge are in place before the
    // start Level resolves (it may name either).
    await registerStyleDocuments(this.assets, this.style.registry);
    // M11 §12.2: Project Recipes are registered before a Level can name them.
    await registerProjectRecipesOf(this.world);
    await this.#uploads?.latest();
    if (this.isStopped) return;
    if (this.level !== undefined) {
      if (isLevelDefinition(this.level)) loadLevel(this.world, this.level);
      else await this.loadLevel(this.level);
    }
    if (this.isStopped) return;
    const level = this.world.resource("level");
    uiRuntimeInternal(this.ui).setLoadingSource(() => level.progress);
  }

  /**
   * Waits for the session restore and the Account settings (at most `restoreTimeoutMs`, never
   * throwing, M06 §13.3 and S9). Called by startPlatform right before the first Frame.
   */
  protected async awaitAccountRestore(): Promise<void> {
    await netGlueOf(this.world)?.beforeFirstFrame();
  }

  /** Everything start() does for this kind of Game (§8.3 steps 5 and 6). */
  protected abstract startPlatform(): Promise<void>;
  /** Undo a start that threw. */
  protected abstract rollBackStart(): void;
  /** stop()'s platform part, before the Simulation is disposed. */
  protected abstract stopPlatform(): void;

  #finishStop(): void {
    this.#stopRequested = false;
    this.#state = "stopped";
    this.#ready = false;
    try {
      this.stopPlatform();
      this.localCoop.uninstall();
      this.#figures.dispose();
      this.#uploads?.dispose();
      this.#uploads = null;
      realtimeGlueOf(this.world)?.dispose(); // closes the realtime connection
      netGlueOf(this.world)?.dispose(); // a pending Account settings upload is sent (keepalive)
      const settings = this.settings as SettingsStoreInternal;
      settings.flushToStorage(); // a change made in the last Frame still reaches storage
      settings.dispose();
      this.simulation.dispose();
    } finally {
      this.logBook.dispose();
    }
  }
}

/** A Game without DOM, renderer, devices or loop. */
export class HeadlessGameHandle extends GameHandle implements HeadlessGame {
  readonly kind = "headless" as const;
  /** `HeadlessGameOptions.devices` (M20 §12.1): the gamepads the driver attaches. */
  readonly #devices: LocalCoopDevices;

  constructor(
    simulation: Simulation,
    logBook: LogBook,
    level: LevelSource | undefined,
    levels: Readonly<Record<string, LevelDefinition>> = {},
    projectId: string | null = null,
    devices: LocalCoopDevices = {},
  ) {
    super(simulation, logBook, level, undefined, levels, projectId);
    this.#devices = devices;
    const getGamepads = devices.getGamepads;
    // M20 §12.1: slot 0 reads the given pads (gamepad adapters only, no keyboard, mouse or touch).
    if (getGamepads !== undefined) this.#detachPads = attachSlot0Gamepads(this.world, getGamepads);
  }

  #detachPads: () => void = () => {};

  /**
   * step() in a loop: a TAE7305 (Ticks held for a Level load) ends one step() call at a Tick
   * boundary; the Ticks it ran count, `level.ready` is awaited, and stepping continues until exactly
   * `ticks` Ticks ran (M04 §6.6). Rejects with the load error when the switch fails.
   */
  async stepAsync(ticks = 1): Promise<void> {
    this.assertUsable("stepAsync()");
    if (!Number.isSafeInteger(ticks) || ticks < 0) throw coreErrors.invalidStepCount({ ticks });
    const level = this.world.resource("level");
    if (ticks === 0) {
      this.step(0);
      return;
    }
    let remaining = ticks;
    while (remaining > 0) {
      if (level.phase === "loading") {
        const ready = level.ready;
        await ready;
        if (this.isStopped) return;
        if (level.phase === "loading" && level.ready === ready) {
          throw new Error("stepAsync: the Level switch settled but Ticks are still held");
        }
        continue;
      }
      const before = this.time.tick;
      try {
        this.step(remaining);
        remaining = 0;
      } catch (error) {
        if (!isToyArtError(error, "TAE7305")) throw error;
        remaining -= this.time.tick - before;
      }
    }
  }

  /** Await every Plugin's load (Rapier), then load options.level (M02 contract §10.1). */
  protected async startPlatform(): Promise<void> {
    await this.simulation.load();
    if (this.isStopped) return;
    // M20 §12.1: the co-op runtime (max > 1) is installed before the start Level loads, so a
    // Level's Characters and the first Frame see every Local Player.
    await this.localCoop.install(this.#devices);
    if (this.isStopped) return;
    await this.loadInitialLevel();
    if (this.isStopped) return;
    await this.awaitAccountRestore();
  }

  protected rollBackStart(): void {}

  protected stopPlatform(): void {
    this.#detachPads();
    this.#detachPads = () => {};
  }
}
