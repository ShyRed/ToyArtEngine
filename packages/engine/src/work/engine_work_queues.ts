/**
 * The engine's own Work Queues (QA-24, M24 contract §3.4): `level-warm-up` (the Level prewarm),
 * `toy-figures` (Toy Figures being generated) and `open-world-chunks` (Chunks not yet built at
 * their desired state). The engine Plugin registers them in its `setup` and unregisters them with
 * its disposer. Queues of other packages are registered by their owners: `generation-pool` and
 * `generation-cache-writes` by procgen, `asset-loads` by assets, the render queues by each render
 * backend, `sfx-renders` by the audio runtime, and since M23 (§3.3) `room-content` by the realtime
 * glue of a Game with realtime (`room_content_queue.ts`).
 *
 * Internal module.
 *
 * @module
 */

import type { WorkQueue, World } from "@toyart/core";
import { toyFigureModelsOf } from "../figures/toy_figure_models.ts";
import type { LevelPrewarm } from "../level_prewarm.ts";
import { openWorldRuntimeOf, pendingChunkBuilds } from "../open_world/open_world_runtime.ts";

/** The `level-warm-up` queue over the Game's prewarm schedule. */
export function levelWarmUpQueue(prewarm: LevelPrewarm): WorkQueue {
  return {
    name: "level-warm-up",
    pending: () => (prewarm.busy ? 1 : 0),
    completed: () => prewarm.completed,
    whenIdle: () => prewarm.idle(),
  };
}

/** The `toy-figures` queue over the World's Toy Figure store. */
export function toyFiguresQueue(world: World): WorkQueue {
  const figures = toyFigureModelsOf(world);
  return {
    name: "toy-figures",
    pending: () => figures.pending,
    completed: () => figures.completed,
    whenIdle: () => figures.whenIdle(),
  };
}

/**
 * The `open-world-chunks` queue: `whenIdle` resolves on the streaming Frame that leaves no Chunk
 * pending ({@link pendingChunkBuilds}, low-detail Chunks included), at once while nothing is
 * pending or the Open World is inactive.
 */
export function openWorldChunksQueue(world: World): WorkQueue {
  const runtime = openWorldRuntimeOf(world);
  return {
    name: "open-world-chunks",
    pending: () => pendingChunkBuilds(runtime),
    completed: () => runtime.chunkBuilds,
    whenIdle: () => {
      if (pendingChunkBuilds(runtime) === 0) return Promise.resolve();
      return new Promise<void>((resolve) => runtime.idleWaiters.push(resolve));
    },
  };
}

/** Registers the engine's queues in the World's registry; returns the unregister function. */
export function registerEngineWorkQueues(world: World, prewarm: LevelPrewarm): () => void {
  const work = world.resource("workQueues");
  const queues = [levelWarmUpQueue(prewarm), toyFiguresQueue(world), openWorldChunksQueue(world)];
  const unregister = queues.map((queue) => work.register(queue));
  return () => {
    for (const remove of unregister) remove();
  };
}
