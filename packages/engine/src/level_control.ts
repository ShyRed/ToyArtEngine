/**
 * Resource `level` (M02 contract §10.3): switch Levels from gameplay. Requests run at the next
 * Tick boundary (core `simulation.afterTick`), never at a Frame boundary, so a replay that crosses
 * a portal is identical headless and in a browser.
 *
 * Also home of {@link loadLevel}, the one function every Level load goes through (`game.loadLevel`,
 * the first Level of `start()`, requests): it runs `loadLevelNow` and records the loaded name.
 *
 * Internal module except for the {@link LevelControl} type.
 *
 * @module
 */

import { defineResource, getLogger, type ResourceDefinition, type World } from "@toyart/core";
import { engineErrors } from "./engine_errors.ts";
import { type LevelDefinition, loadLevelNow, validateLevel } from "./level.ts";

/** Resource "level" (ResourceTypes.level = LevelControl): switch Levels from gameplay. */
export interface LevelControl {
  /** Name of the last loaded Level, or null. */
  readonly current: string | null;
  /** Name of the Level requested for the next Tick boundary, or null. */
  readonly pending: string | null;
  /**
   * Load `level` at the next Tick boundary (core simulation.afterTick): called inside a phase, right
   * after the current Tick; outside phases, after the next Tick that runs (use game.loadLevel there).
   * Same steps as game.loadLevel. A second request before the switch replaces the first and logs
   * TAE9007 (warn).
   *
   * The Level is validated at once (TAE1001, TAE1003, TAE1114 are thrown by this call), so a broken
   * Level fails where it is requested, not later at the Tick boundary.
   */
  request(level: LevelDefinition): void;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    level: LevelControl;
  }
}

/** Queues a callback for the next Tick boundary: the Simulation's `afterTick`. */
export interface TickBoundaryScheduler {
  /** `level` names the requested Level for the TAE9010 message of a scheduler not attached yet. */
  afterTick(callback: () => void, level?: string): void;
}

/**
 * A {@link TickBoundaryScheduler} whose Simulation is attached after creation: `createGame` builds
 * the engine Plugin (and so this Resource's factory) before the Simulation exists.
 */
export interface LateTickBoundaryScheduler extends TickBoundaryScheduler {
  /** Attach the Simulation's afterTick. Called once by createGame. */
  attach(scheduler: TickBoundaryScheduler): void;
}

/** Create a scheduler that forwards to the Simulation attached later. */
export function createLateTickBoundaryScheduler(): LateTickBoundaryScheduler {
  let target: TickBoundaryScheduler | null = null;
  return {
    attach(scheduler: TickBoundaryScheduler): void {
      target = scheduler;
    },
    afterTick(callback: () => void, level = "?"): void {
      if (target === null) throw engineErrors.levelRequestBeforeStart({ level });
      target.afterTick(callback);
    },
  };
}

const engineLog = getLogger("engine");

/** Internal: the value of the `level` Resource. */
export class LevelControlState implements LevelControl {
  readonly #world: World;
  readonly #scheduler: TickBoundaryScheduler;
  #current: string | null = null;
  #pending: LevelDefinition | null = null;
  /** An afterTick callback is queued (it loads whatever is pending when it runs). */
  #scheduled = false;
  readonly #onLoaded: () => void;

  constructor(world: World, scheduler: TickBoundaryScheduler, onLoaded: () => void = () => {}) {
    this.#world = world;
    this.#scheduler = scheduler;
    this.#onLoaded = onLoaded;
  }

  get current(): string | null {
    return this.#current;
  }

  get pending(): string | null {
    return this.#pending?.name ?? null;
  }

  request(level: LevelDefinition): void {
    validateLevel(this.#world, level);
    const previous = this.#pending;
    if (!this.#scheduled) {
      this.#scheduler.afterTick(() => this.#switchToPending(), level.name);
      this.#scheduled = true;
    }
    if (previous !== null) {
      engineLog.warn(
        engineErrors.levelRequestReplaced({ previous: previous.name, next: level.name }),
      );
    }
    this.#pending = level;
  }

  /** The pending request (loadLevel snapshots it before a load). */
  get pendingRequest(): LevelDefinition | null {
    return this.#pending;
  }

  /**
   * Step 7 of §10.3: called by {@link loadLevel} after every load. Clears the request that was
   * pending before the load (a load replaces it), but not one made during the load (from
   * `level.setup`), which still switches at the next Tick boundary. Then notifies the
   * Level-loaded listener (the renderer prewarm, M03 §11.4).
   */
  noteLoaded(name: string, pendingBeforeLoad: LevelDefinition | null): void {
    this.#current = name;
    if (this.#pending === pendingBeforeLoad) this.#pending = null;
    this.#onLoaded();
  }

  #switchToPending(): void {
    this.#scheduled = false;
    const level = this.#pending;
    if (level === null) return; // a game.loadLevel in between replaced the request
    try {
      loadLevel(this.#world, level);
    } finally {
      if (this.#pending === level) this.#pending = null;
    }
  }
}

/**
 * Internal: load a Level now (outside phases, TAE1110), with every step of §10.3, and record it as
 * `level.current` (which also clears the request pending before the load; a request made during
 * the load, from `level.setup`, stays pending).
 */
export function loadLevel(world: World, level: LevelDefinition): void {
  const control = world.resource("level");
  const state = control instanceof LevelControlState ? control : null;
  const pendingBeforeLoad = state?.pendingRequest ?? null;
  loadLevelNow(world, level);
  state?.noteLoaded(level.name, pendingBeforeLoad);
}

/**
 * Resource "level" for one Game: requests are queued on `scheduler` (the Simulation's afterTick);
 * `onLoaded` runs after every Level load.
 */
export function createLevelControlResource(
  scheduler: TickBoundaryScheduler,
  onLoaded?: () => void,
): ResourceDefinition<"level", LevelControl> {
  return defineResource("level", {
    doc:
      "The current Level and Level switches requested from gameplay (run at the next Tick boundary).",
    create: (world): LevelControl => new LevelControlState(world, scheduler, onLoaded),
  });
}
