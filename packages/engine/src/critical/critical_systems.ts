/**
 * The engine's Critical Data Systems (M12 contract §13.1, §13.4):
 *
 * - `engine.criticalContent` (`postRender`, before `engine.kitColliders`, runs in Edit Mode and
 *   Play; M13: idle while the Open World path runs, which builds every Chunk itself): compares the Level load, its Level Recipe setting, the `criticalData` revision and the
 *   connectivity with what it built, by reference and number, so a steady Frame allocates nothing
 *   (PERF-05 gate `critical_content_alloc_test.ts`). Changes go to `syncCriticalContent`, which
 *   loads with the generation code. While Ticks are held (Edit Mode) or the Game is paused, no
 *   character can move, so the Level is ready as soon as its Entities are built.
 * - `engine.criticalHold` (`postTick`, after the physics writeback): while characters are held or
 *   a lift is pending, runs `holdCriticalCharacters` (`critical_hold.ts`, with the generation
 *   code): holds the characters this client simulates until the Critical Data's colliders have
 *   bodies, releases them on unavailability or after 10 s (TAE9022), and lifts characters out of
 *   the ground after a regeneration.
 *
 * Internal module.
 *
 * @module
 */

import { type AnySystemDefinition, defineSystem, type FrameTime, type World } from "@toyart/core";
import type {} from "@toyart/procgen";
import type { LevelControl } from "@toyart/world";
import { loadedGeneration, requestGeneration } from "../generation/generation_wiring.ts";
import { openWorldRuntimeOf } from "../open_world/open_world_runtime.ts";
import {
  criticalConnectivityOf,
  type CriticalRuntime,
  criticalRuntimeOf,
  criticalStoreOf,
  markCriticalReady,
} from "./critical_runtime.ts";

const CONTENT_DOC =
  "Keeps runtime Entities built from the Level's Critical Data (Level Recipe, terrain and proxy colliders, walls, layout Kit Grids); no uid, never saved.";
const HOLD_DOC =
  "Holds the characters this client simulates until the Level's Critical Data colliders exist, and lifts them out of the ground after a regeneration.";

/**
 * The identity of the current Level load: `LevelControl`'s load serial, which a hot reload of the
 * Level (or of a Prefab it uses) keeps, so a hot reload is not a new Level load.
 */
function levelLoadOf(control: LevelControl): unknown {
  const serial = (control as { readonly loadSerial?: number }).loadSerial;
  return serial ?? control.document ?? control.current;
}

/**
 * The raw setting the Level Recipe Entity follows: the editor's working one while its Level is
 * the current one, else the document's.
 */
function settingOf(runtime: CriticalRuntime, control: LevelControl): unknown {
  if (
    runtime.working !== undefined &&
    runtime.workingLevel === (control.currentId ?? control.current)
  ) return runtime.working;
  return (control.document?.settings as { recipe?: unknown } | undefined)?.recipe;
}

/**
 * Readiness without Ticks: while Ticks are held or the Game is paused, `engine.criticalHold` does
 * not run, and no character can move, so built Entities make the Level ready. A lift stays due for
 * the first Tick after the Ticks resume.
 */
function readyWithoutTicks(world: World, runtime: CriticalRuntime, time: FrameTime): void {
  if (runtime.ready || runtime.revision === 0) return;
  if (!time.paused && world.resource("time").holds.length === 0) return;
  runtime.liftPending = true;
  markCriticalReady(runtime);
}

/**
 * While the Open World path runs: the Level build's Entities go (once) and the Level counts as
 * ready, so `whenReady()` and the M12 hold leave the Open World's Chunks to it. The built state
 * is forgotten, so leaving the Open World Room rebuilds the Level's Chunk.
 */
function leaveToOpenWorld(world: World, runtime: CriticalRuntime): void {
  if (runtime.builtLevel === undefined && runtime.ready) return;
  for (const entity of runtime.entities) {
    if (world.get(entity.id) === entity) world.despawn(entity);
  }
  runtime.entities.length = 0;
  runtime.recipeEntity = null;
  runtime.colliders = 0;
  runtime.objects = 0;
  runtime.builtLevel = undefined;
  runtime.builtSetting = undefined;
  runtime.builtData = null;
  runtime.revision = 0;
  markCriticalReady(runtime);
}

/** Creates `engine.criticalContent`. */
export function createCriticalContentSystem(): AnySystemDefinition {
  return defineSystem({
    phase: "postRender",
    after: ["engine.settingsSave"],
    before: ["engine.kitColliders"],
    doc: CONTENT_DOC,
    run(world, { log, time }) {
      const runtime = criticalRuntimeOf(world);
      // M13 §8.1: an Open World's Chunks (the home Chunk included) are engine.openWorldStreaming's.
      if (openWorldRuntimeOf(world).active) {
        leaveToOpenWorld(world, runtime);
        return;
      }
      const control = world.resource("level");
      const level = levelLoadOf(control);
      const setting = settingOf(runtime, control);
      const store = criticalStoreOf(world);
      const connectivity = criticalConnectivityOf(world);
      if (
        level === runtime.builtLevel && setting === runtime.builtSetting &&
        (store?.revision ?? -1) === runtime.builtStoreRevision &&
        connectivity === runtime.builtConnectivity
      ) {
        readyWithoutTicks(world, runtime, time);
        return;
      }
      const code = loadedGeneration(world);
      if (code === null) {
        requestGeneration(world, log);
        return;
      }
      code.syncCriticalContent(world, runtime, {
        level,
        levelName: control.currentId ?? control.current ?? "",
        document: control.document,
        setting,
        store,
        connectivity,
        tick: time.tick,
      }, log);
      readyWithoutTicks(world, runtime, time);
    },
  });
}

/** Creates `engine.criticalHold`. */
export function createCriticalHoldSystem(): AnySystemDefinition {
  return defineSystem({
    phase: "postTick",
    after: ["physicsWriteback"],
    before: ["core.hierarchy"],
    queries: { characters: { with: ["characterController", "transform"] } },
    doc: HOLD_DOC,
    run(world, { queries, time, log }) {
      const runtime = criticalRuntimeOf(world);
      if (!runtime.holding && !runtime.liftPending) return;
      const code = loadedGeneration(world);
      if (code === null) {
        requestGeneration(world, log);
        return;
      }
      code.holdCriticalCharacters(world, runtime, queries.characters.entities, time, log);
    },
  });
}
