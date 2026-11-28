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
  type EventBus,
  type FrameReport,
  getLogger,
  hashWorld,
  type HashWorldOptions,
  type Logger,
  type RegistryView,
  type SeededRandom,
  type Simulation,
  type TimeControl,
  type World,
} from "@toyart/core";
import { type GameInput, getGameInput, type Haptics } from "@toyart/input";
import type { PhysicsWorld } from "@toyart/physics";
import type { Renderer } from "@toyart/render";
import type { GeneratorRegistry } from "@toyart/procgen";
import type { StyleState } from "@toyart/style";
import { type AutomationHost, createAutomation, type ToyArtAutomation } from "./automation.ts";
import { engineErrors } from "./engine_errors.ts";
import type { GameBase, GameState, HeadlessGame } from "./game.ts";
import type { LevelDefinition } from "./level.ts";
import { loadLevel } from "./level_control.ts";
import type { LogBook } from "./log_book.ts";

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
  readonly automation: ToyArtAutomation;
  readonly physics: PhysicsWorld;
  readonly haptics: Haptics;
  readonly generators: GeneratorRegistry;

  protected readonly simulation: Simulation;
  protected readonly logBook: LogBook;
  protected readonly level: LevelDefinition | undefined;
  #state: GameState = "created";
  #startCalled = false;
  #ready = false;
  /** stop() was called inside a phase; it finishes when the running step()/advance() returns. */
  #stopRequested = false;

  constructor(
    simulation: Simulation,
    logBook: LogBook,
    level: LevelDefinition | undefined,
    renderer: Renderer | undefined,
  ) {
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
    this.generators = this.world.resource("generators");
    const host: AutomationHost = {
      game: this,
      renderer,
      isReady: () => this.#ready,
      assertUsable: (method) => this.assertUsable(method),
      logBook,
    };
    this.automation = createAutomation(host);
  }

  get state(): GameState {
    return this.#state;
  }

  async start(): Promise<void> {
    this.assertUsable("start()");
    if (this.#startCalled) throw engineErrors.gameAlreadyStarted({ state: this.#state });
    this.#startCalled = true;
    try {
      await this.startPlatform();
    } catch (error) {
      if (this.#state !== "stopped") {
        this.rollBackStart();
        this.#startCalled = false; // a failed start (missing container, no backend) may be retried
      }
      throw error;
    }
    if (this.#state === "stopped") return; // stop() was called while starting
    this.#state = "running";
    this.#ready = true;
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
    } finally {
      this.finishRequestedStop();
    }
  }

  advance(realDeltaSeconds: number): FrameReport {
    this.assertUsable("advance()");
    try {
      return this.simulation.advance(realDeltaSeconds);
    } finally {
      this.finishRequestedStop();
    }
  }

  loadLevel(level: LevelDefinition): Promise<void> {
    try {
      this.assertUsable("loadLevel()");
      loadLevel(this.world, level);
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error);
    }
  }

  stateHash(options?: HashWorldOptions): number {
    this.assertUsable("stateHash()");
    return hashWorld(this.world, options);
  }

  setSystemEnabled(name: string, enabled: boolean): void {
    this.assertUsable("setSystemEnabled()");
    this.simulation.setSystemEnabled(name, enabled);
  }

  printSystems(): string {
    this.assertUsable("printSystems()");
    return this.simulation.describeSchedule();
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

  /** Loads options.level, if any (with physics reset and settle, M02 contract §10.3). */
  protected loadInitialLevel(): void {
    if (this.level !== undefined) loadLevel(this.world, this.level);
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
      this.simulation.dispose();
    } finally {
      this.logBook.dispose();
    }
  }
}

/** A Game without DOM, renderer, devices or loop. */
export class HeadlessGameHandle extends GameHandle implements HeadlessGame {
  readonly kind = "headless" as const;

  constructor(simulation: Simulation, logBook: LogBook, level: LevelDefinition | undefined) {
    super(simulation, logBook, level, undefined);
  }

  /** Await every Plugin's load (Rapier), then load options.level (M02 contract §10.1). */
  protected async startPlatform(): Promise<void> {
    await this.simulation.load();
    if (this.isStopped) return;
    this.loadInitialLevel();
  }

  protected rollBackStart(): void {}

  protected stopPlatform(): void {}
}
