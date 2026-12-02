/**
 * Per-World state of the engine's Critical Data dressing (M12 contract §13): what
 * `engine.criticalContent` built, the hold of §13.4, readiness for `game.critical.whenReady()`,
 * and the seams other code uses (the editor's working Level Recipe setting, a test store and a
 * test connectivity probe).
 *
 * Eager and small: the Systems read it on every Frame and Tick without allocating; the building
 * code (`critical_build.ts`, `critical_sync.ts`) loads with the generation code.
 *
 * Internal module.
 *
 * @module
 */

import type { CriticalChunk, CriticalDataStore, Entity, EntityId, Vec3, World } from "@toyart/core";
import type { LevelRecipeSetting } from "@toyart/world";
import { realtimeGlueOf } from "../net/realtime_glue.ts";
import type { CheckedLevelRecipe } from "./critical_setting.ts";

/**
 * A Level Recipe setting (`settings.recipe`, M12 §5.1): Recipe name, world seed (uint32) and
 * `"<stepId>.<param>"` overrides; `@toyart/world`'s `LevelRecipeSetting`.
 */
export type LevelRecipeSettingData = LevelRecipeSetting;

/** Hold timeout of §13.4 (TUNED): characters are released after this without Critical Data. */
export const CRITICAL_HOLD_TIMEOUT_MS = 10_000;

/** Where this client is relative to a Room. */
export type CriticalConnectivity = "offline" | "connecting" | "inRoom";

/** The engine's Critical Data state of one World. */
export interface CriticalRuntime {
  // What engine.criticalContent last saw (compared by reference on steady Frames).
  /**
   * The Level load the content belongs to (`LevelControl`'s load serial, which a hot reload of the
   * Level or its Prefabs keeps); undefined before the first Frame.
   */
  builtLevel: unknown;
  /** The setting object last seen (document's or working). */
  builtSetting: unknown;
  /** `criticalData.revision` last seen; −1 without a store. */
  builtStoreRevision: number;
  /** The connectivity last seen (offline and Room changes re-run the sync). */
  builtConnectivity: CriticalConnectivity;

  // What was built.
  /** The parsed setting; null without a Level Recipe. */
  setting: LevelRecipeSettingData | null;
  /** The checked setting (null: none or unknown Recipe); reused by revision-only rebuilds. */
  checked: CheckedLevelRecipe | null;
  /** True when the Level Recipe is known and has critical steps. */
  hasCriticalSteps: boolean;
  /** The Level's Chunk. */
  chunk: { x: number; z: number };
  /** Revision of the Critical Data the Entities were built from; 0 when none. */
  revision: number;
  /** The Critical Data object the Entities were built from; null when none. */
  builtData: CriticalChunk | null;
  /** Name and seed the Entities were built with. */
  builtName: string;
  builtSeed: number;
  /** Every runtime Entity (despawned before each rebuild and on Level switch). */
  readonly entities: Entity[];
  /** The Level Recipe Entity, or null. */
  recipeEntity: Entity | null;
  /** Runtime collider Entities and Gameplay Object Entities of the last build. */
  colliders: number;
  objects: number;
  /** Date.now() of the last build; 0 before. */
  lastApplyMs: number;
  /** TAE9021 was logged for the current Level load. */
  warnedUnavailable: boolean;
  /** Visual Recipe names already reported as TAE7918 (once per name). */
  readonly unknownRecipes: Set<string>;

  // Hold and lift (§13.4).
  /** Characters are being held. */
  holding: boolean;
  /** The Tick holding started at; −1 until the first held Tick. */
  holdStart: number;
  /** Positions held, by Entity. */
  readonly held: Map<EntityId, Vec3>;
  /** The Frame's tick when the Entities were built (their bodies exist from the next Tick). */
  builtAtTick: number;
  /** A regeneration replaced earlier Critical Data: lift characters below the new terrain. */
  liftPending: boolean;

  // Readiness (game.critical.whenReady()).
  ready: boolean;
  readonly waiters: (() => void)[];

  // Seams.
  /** The editor's working setting (undefined: use the document's; null: no Level Recipe). */
  working: LevelRecipeSettingData | null | undefined;
  /** The Level (`currentId`, else `current`) the working setting belongs to. */
  workingLevel: string | null;
  /** A store set by tests; null: the `criticalData` Resource. */
  storeOverride: CriticalDataStore | null;
  /** A connectivity probe set by tests; null: the realtime glue. */
  connectivityOverride: (() => CriticalConnectivity) | null;
}

const runtimes = new WeakMap<World, CriticalRuntime>();

/** The Critical Data state of `world` (created on first use). */
export function criticalRuntimeOf(world: World): CriticalRuntime {
  let runtime = runtimes.get(world);
  if (runtime === undefined) {
    runtime = {
      builtLevel: undefined,
      builtSetting: undefined,
      builtStoreRevision: -1,
      builtConnectivity: "offline",
      setting: null,
      checked: null,
      hasCriticalSteps: false,
      chunk: { x: 0, z: 0 },
      revision: 0,
      builtData: null,
      builtName: "",
      builtSeed: 0,
      entities: [],
      recipeEntity: null,
      colliders: 0,
      objects: 0,
      lastApplyMs: 0,
      warnedUnavailable: false,
      unknownRecipes: new Set(),
      holding: false,
      holdStart: -1,
      held: new Map(),
      builtAtTick: -1,
      liftPending: false,
      ready: true,
      waiters: [],
      working: undefined,
      workingLevel: null,
      storeOverride: null,
      connectivityOverride: null,
    };
    runtimes.set(world, runtime);
  }
  return runtime;
}

/** The `criticalData` store: a test override, else the Resource, else undefined. */
export function criticalStoreOf(world: World): CriticalDataStore | undefined {
  const runtime = criticalRuntimeOf(world);
  if (runtime.storeOverride !== null) return runtime.storeOverride;
  return hasCriticalResource(world) ? world.resource("criticalData") : undefined;
}

const resourceChecked = new WeakMap<World, boolean>();

function hasCriticalResource(world: World): boolean {
  let known = resourceChecked.get(world);
  if (known === undefined) {
    known = world.registry.resources().some((resource) => resource.name === "criticalData");
    resourceChecked.set(world, known);
  }
  return known;
}

/** Offline (no realtime or status offline), connecting, or in a Room. */
export function criticalConnectivityOf(world: World): CriticalConnectivity {
  const runtime = criticalRuntimeOf(world);
  if (runtime.connectivityOverride !== null) return runtime.connectivityOverride();
  const room = realtimeGlueOf(world)?.room;
  if (room === undefined || room.status === "offline") return "offline";
  return room.info === null ? "connecting" : "inRoom";
}

/** The current Level's key for the working setting: its Asset ID, else its name; null before one. */
export function currentLevelOf(world: World): string | null {
  const control = world.resource("level");
  return control.currentId ?? control.current;
}

/**
 * The editor seam of §14: the working Level Recipe setting of the Edit State of Level `level` (by
 * default the World's current Level: its Asset ID, else its name). `undefined` goes back to the
 * Level document's setting. The setting applies only while `level` is the current Level, so
 * another Level loaded meanwhile (a Test Run's `level.request`) dresses its own setting. Cosmetic
 * override changes reach the Level Recipe Entity's `recipe.overrides` at once (local, no collider
 * changes).
 */
export function setWorkingLevelRecipe(
  world: World,
  setting: LevelRecipeSettingData | null | undefined,
  level: string | null = currentLevelOf(world),
): void {
  const runtime = criticalRuntimeOf(world);
  runtime.working = setting;
  runtime.workingLevel = setting === undefined ? null : level;
}

/** Test seam: dress from `store` instead of the `criticalData` Resource (null: the Resource). */
export function useCriticalDataStore(world: World, store: CriticalDataStore | null): void {
  criticalRuntimeOf(world).storeOverride = store;
}

/** Test seam: answer connectivity with `probe` instead of the realtime glue (null: the glue). */
export function useCriticalConnectivity(
  world: World,
  probe: (() => CriticalConnectivity) | null,
): void {
  criticalRuntimeOf(world).connectivityOverride = probe;
}

/** Marks the Level ready (or unavailable) and resolves every `whenReady()` waiter. */
export function markCriticalReady(runtime: CriticalRuntime): void {
  runtime.ready = true;
  runtime.holding = false;
  runtime.holdStart = -1;
  runtime.held.clear();
  const waiters = runtime.waiters.splice(0);
  for (const resolve of waiters) resolve();
}

/** Resolves when the current Level's Critical Data is applied with colliders, or unavailable. */
export function whenCriticalReady(world: World): Promise<void> {
  const runtime = criticalRuntimeOf(world);
  if (runtime.ready) return Promise.resolve();
  return new Promise((resolve) => runtime.waiters.push(resolve));
}
