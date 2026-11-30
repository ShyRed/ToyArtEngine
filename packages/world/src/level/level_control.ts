/**
 * Resource `level` (moved from `@toyart/engine` and widened in M04 §6.6; M02 contract §10.3):
 * switch Levels from gameplay. Requests run at a Tick boundary (core `simulation.afterTick`), never
 * at a Frame boundary, so a replay that crosses a portal is identical headless and in a browser.
 * Level documents and Asset IDs resolve first; while their Assets load at the boundary, Ticks are
 * held (`TimeControl.hold`, D10), so the switch Tick never depends on load time.
 *
 * Also home of {@link loadLevel}, the one function code Level loads go through (`game.loadLevel`,
 * the first Level of `start()`, requests): it runs `loadLevelNow` and records the loaded name.
 * The state machine itself lives in `level_control_state.ts`.
 *
 * @module
 */

import { defineResource, type ResourceDefinition, type World } from "@toyart/core";
import type { LoadProgress } from "@toyart/assets";
import { worldErrors } from "../world_errors.ts";
import type { LevelDefinition, LevelSource } from "./level_definition.ts";
import type { LevelDocument } from "./level_document.ts";
import { LevelControlState } from "./level_control_state.ts";
import { loadLevelNow } from "./load_level.ts";

export { LevelControlState } from "./level_control_state.ts";

/** Options of {@link loadLevel} (M08 §13.3). */
export interface LoadLevelOptions {
  /**
   * Default true. false: the Level Script (a document's `script`, a code Level's `setup`) does not
   * run; the editor loads its Edit State this way and runs it later with `runLevelScript`.
   */
  readonly script?: boolean;
}

/** Options of {@link LevelControl.request} and game.loadLevel. */
export interface LevelRequestOptions extends LoadLevelOptions {
  /**
   * Spawn Point to place atSpawnPoint Entities at (default: the document's `settings.spawnPoint`,
   * else "default"; a missing name keeps authored positions, TAE7306 warning when not "default").
   */
  readonly spawnPoint?: string;
  /**
   * Default false. true: Level entries (and Prefab instance children) with
   * `persistence.editorOnly` spawn too; the M08 editor loads its Edit State this way (M04 WLD-15).
   */
  readonly spawnEditorOnly?: boolean;
  /** Default { kind: "cut" }. */
  readonly transition?: LevelTransition;
  /** Progress of the asset preload (AST-12). */
  readonly onProgress?: (progress: LoadProgress) => void;
}

/** How the view changes during a Level switch. */
export type LevelTransition =
  | { readonly kind: "cut" }
  | { readonly kind: "fade"; readonly durationS: number /* out and in, each; default 0.35 */ };

/** Where a Level switch is: "idle" | "fadingOut" | "loading" | "fadingIn". */
export type LevelPhase = "idle" | "fadingOut" | "loading" | "fadingIn";

/** Resource "level" (ResourceTypes.level = LevelControl): switch Levels from gameplay. */
export interface LevelControl {
  /** Name of the last loaded Level, or null. */
  readonly current: string | null;
  /** Asset ID when loaded from one (or LevelDefinition.id), else null. */
  readonly currentId: string | null;
  /** Name or Asset ID of the pending request, or null. */
  readonly pending: string | null;
  /** "idle" | "fadingOut" | "loading" | "fadingIn". */
  readonly phase: LevelPhase;
  /** 0 = fully visible, 1 = fully faded (render's fade overlay reads it; Tick-counted). */
  readonly fade: number;
  /**
   * Progress of the preload of the pending Level while phase === "loading"; null otherwise (M05
   * §12.5). Filled from the same `onProgress` stream as `LevelRequestOptions.onProgress`, for every
   * request after `start()` (Level Portals included); all zeros until the first report. Engine glue
   * feeds it to the ui loading screen.
   */
  readonly progress: Readonly<LoadProgress> | null;
  /** Resolves after the requested Level is live (rejects with the load error). */
  readonly ready: Promise<void>;
  /**
   * Request a Level switch at a Tick boundary. Code Levels are validated at once (TAE1001,
   * TAE1003, TAE1114 are thrown by this call) and switch right after the current Tick (inside a
   * phase) or after the next Tick that runs (outside phases; game.loadLevel loads at once).
   * Level documents and Asset IDs resolve first (failures reject `ready`); a `cut` requested
   * outside phases switches at once when everything is loaded, otherwise Ticks hold until it is.
   * A fade runs ceil(durationS · tickRate) Ticks out, switches, and as many in. A second request
   * before the switch replaces the first and logs TAE7309 (warn); a request before the Simulation
   * exists throws TAE7310.
   */
  request(level: LevelSource, options?: LevelRequestOptions): void;
  /** The last loaded document (resolved), or null for code Levels. Hot apply diffs against it. */
  readonly document: Readonly<LevelDocument> | null;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    level: LevelControl;
  }
}

/** Queues a callback for the next Tick boundary: the Simulation's `afterTick`. */
export interface TickBoundaryScheduler {
  /** `level` names the requested Level for the TAE7310 message of a scheduler not attached yet. */
  afterTick(callback: () => void, level?: string): void;
  /** False while no Simulation is attached (requests throw TAE7310). Absent = attached. */
  readonly attached?: boolean;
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
    get attached(): boolean {
      return target !== null;
    },
    afterTick(callback: () => void, level = "?"): void {
      if (target === null) throw worldErrors.levelRequestBeforeStart({ level });
      target.afterTick(callback);
    },
  };
}

/**
 * Internal: load a code Level now (outside phases, TAE1110), with every step of §10.3, and record
 * it as `level.current` (which also clears the request pending before the load; a request made
 * during the load, from `level.setup`, stays pending). The previous Level's Asset lease is released.
 * With `{ script: false }` the Level's `setup` does not run (M08 §13.3).
 */
export function loadLevel(
  world: World,
  level: LevelDefinition,
  spawnPoint = "default",
  options: LoadLevelOptions = {},
): void {
  const control = world.resource("level");
  const state = control instanceof LevelControlState ? control : null;
  const pendingBeforeLoad = state?.pendingRequest ?? null;
  loadLevelNow(world, level, spawnPoint, options.script !== false);
  state?.noteLoaded(level, pendingBeforeLoad, spawnPoint);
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
      "The current Level and Level switches requested from gameplay (run at a Tick boundary; Ticks hold while a Level's Assets load).",
    create: (world): LevelControl => new LevelControlState(world, scheduler, onLoaded),
  });
}
