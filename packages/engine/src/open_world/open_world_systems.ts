/**
 * The engine Plugin's Open World Systems (M13 §6.2, §8.1, §8.5):
 *
 * - `engine.recenter` (`preTick`, first): Floating Origin Recenters (`recenter.ts`).
 * - `engine.openWorldStreaming` (`postRender`, after `engine.settingsSave`, before
 *   `engine.criticalContent`): activation (`open_world_activation.ts`), then one streaming Frame
 *   (`open_world_stream.ts`, loaded with the generation code).
 * - `engine.openWorldHold` (`postTick`, after the physics writeback, before `core.hierarchy`):
 *   stalls and the bounds' soft border (`open_world_hold.ts`).
 *
 * Activation and the hold load on demand (`open_world_code.ts`): the streaming System requests the
 * Open World code once a Level with `settings.openWorld` is current and does nothing until it is
 * there; the hold only runs while the Open World is active, which needs that code.
 *
 * Internal module.
 *
 * @module
 */

import { type AnySystemDefinition, defineSystem } from "@toyart/core";
import { loadedGeneration, requestGeneration } from "../generation/generation_wiring.ts";
import { levelWantsOpenWorld, loadedOpenWorld, requestOpenWorld } from "./open_world_code.ts";
import { openWorldRuntimeOf, reportChunkChanges, resolveSettled } from "./open_world_runtime.ts";
import { createRecenterSystem, type ResolvedFloatingOrigin } from "./recenter.ts";

const STREAMING_DOC =
  "Streams the Open World's Chunks around the focus: requests and releases, then activation units (low terrain, content, colliders) under a 2 ms Frame budget.";
const HOLD_DOC =
  "Holds owned Entities at the border of a Chunk without colliders (a soft wall) and spawns in place until their Chunk has colliders, re-requests it, shows the loading hint, and clamps owned Entities into the Open World's bounds.";

/** Creates `engine.openWorldStreaming`. */
function createOpenWorldStreamingSystem(): AnySystemDefinition {
  return defineSystem({
    phase: "postRender",
    after: ["engine.settingsSave"],
    before: ["engine.criticalContent"],
    doc: STREAMING_DOC,
    queries: {
      characters: { with: ["characterController", "transform"] },
      cameras: { with: ["camera", "transform"] },
    },
    run(world, { queries, log }) {
      const glue = loadedOpenWorld();
      if (glue === null) {
        if (levelWantsOpenWorld(world)) requestOpenWorld(log);
        return;
      }
      const link = glue.updateActivation(world, log);
      const runtime = openWorldRuntimeOf(world);
      if (link === null || !runtime.active) return;
      const code = loadedGeneration(world);
      if (code === null) {
        requestGeneration(world, log);
        reportChunkChanges(runtime);
        resolveSettled(runtime);
        return;
      }
      code.streamOpenWorld(
        world,
        runtime,
        link,
        queries.characters.entities,
        queries.cameras.entities,
        log,
      );
    },
  });
}

/** Creates `engine.openWorldHold`. */
function createOpenWorldHoldSystem(): AnySystemDefinition {
  return defineSystem({
    phase: "postTick",
    after: ["physicsWriteback"],
    before: ["core.hierarchy"],
    doc: HOLD_DOC,
    queries: {
      bodies: { with: ["rigidBody", "transform"] },
      characters: { with: ["characterController", "transform"] },
    },
    run(world, { queries, time, log }) {
      const glue = loadedOpenWorld();
      if (glue === null) return; // never active without it
      glue.holdOpenWorld(world, queries.bodies.entities, queries.characters.entities, time, log);
    },
  });
}

/** The Open World Systems of one Game, by key. */
export function createOpenWorldSystems(
  floatingOrigin: ResolvedFloatingOrigin,
): Readonly<Record<string, AnySystemDefinition>> {
  return {
    recenter: createRecenterSystem(floatingOrigin),
    openWorldStreaming: createOpenWorldStreamingSystem(),
    openWorldHold: createOpenWorldHoldSystem(),
  };
}
