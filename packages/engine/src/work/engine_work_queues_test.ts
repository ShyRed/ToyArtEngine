/**
 * The engine's own Work Queues (QA-24, M24 contract §3.4): `level-warm-up`, `toy-figures` and
 * `open-world-chunks`, each with `pending`, `completed` and `whenIdle`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import "../../mod.ts"; // the Component and Resource declarations of the engine
import { createSimulation } from "@toyart/core";
import { ToyFigureModels } from "../figures/toy_figure_models.ts";
import { createLevelPrewarm } from "../level_prewarm.ts";
import {
  chunkRecordOf,
  isSettled,
  openWorldRuntimeOf,
  resolveSettled,
} from "../open_world/open_world_runtime.ts";
import { levelWarmUpQueue, openWorldChunksQueue, toyFiguresQueue } from "./engine_work_queues.ts";
import type { CriticalChunk, World } from "@toyart/core";

/** Lets promise callbacks run. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

Deno.test("level-warm-up is pending from the Level load until its prewarm ran", async () => {
  const prewarm = createLevelPrewarm();
  const queue = levelWarmUpQueue(prewarm);
  let finish!: () => void;
  prewarm.attach(() => new Promise<void>((resolve) => finish = resolve));
  assertEquals([queue.pending(), queue.completed()], [0, 0]);
  prewarm.levelLoaded();
  assertEquals(queue.pending(), 1, "waits for its Frame");
  prewarm.frameRendered();
  let idle = false;
  const waiting = queue.whenIdle().then(() => idle = true);
  await tick();
  assertEquals([queue.pending(), idle], [1, false], "running");
  finish();
  await waiting;
  assertEquals([queue.pending(), queue.completed(), idle], [0, 1, true]);
});

Deno.test("toy-figures counts figures being generated", async () => {
  const figures = new ToyFigureModels(() => 0);
  const world = { resource: () => figures } as unknown as World;
  const queue = toyFiguresQueue(world);
  figures.started();
  figures.started();
  assertEquals([queue.pending(), queue.completed()], [2, 0]);
  const idle = queue.whenIdle();
  figures.finished();
  figures.finished();
  await idle;
  assertEquals([queue.pending(), queue.completed()], [0, 2]);
});

Deno.test("open-world-chunks: Chunks not built at their desired state, a teleport, settled waiters", async () => {
  const simulation = createSimulation();
  const world = simulation.world;
  const runtime = openWorldRuntimeOf(world);
  const queue = openWorldChunksQueue(world);
  const record = chunkRecordOf(runtime, { x: 0, z: 0 });
  record.desired = "render";
  assertEquals(queue.pending(), 0, "inactive: nothing streams");
  runtime.active = true;
  runtime.teleportTo = { x: 0, y: 0, z: 0 };
  assertEquals(queue.pending(), 2, "one Chunk to build, one teleport to apply");
  let idle = false;
  const waiting = queue.whenIdle().then(() => idle = true);
  runtime.teleportTo = null;
  record.collidersBuilt = true; // built past its desired state is not settled either
  record.desired = "simulate";
  resolveSettled(runtime);
  await waiting;
  assertEquals([queue.pending(), idle], [0, true]);
  assertEquals(queue.completed(), 1, "one built-state change counted");
  resolveSettled(runtime);
  assertEquals(queue.completed(), 1, "no change, no count");
  simulation.dispose();
});

Deno.test("open-world-chunks: a low-detail Chunk is pending until its late summary is built", async () => {
  const simulation = createSimulation();
  const world = simulation.world;
  const runtime = openWorldRuntimeOf(world);
  const queue = openWorldChunksQueue(world);
  runtime.active = true;
  const near = chunkRecordOf(runtime, { x: 0, z: 0 });
  near.desired = "render";
  near.contentData = { revision: 1 } as unknown as CriticalChunk; // the render ring is built
  const far = chunkRecordOf(runtime, { x: 6, z: 0 });
  far.desired = "lowDetail";
  far.data = "requested";
  resolveSettled(runtime);
  assertEquals(isSettled(runtime), true, "whenSettled looks at simulate and render only");
  assertEquals(queue.pending(), 1, "the ring-6 summary is still on its way");
  let idle = false;
  const waiting = queue.whenIdle().then(() => idle = true);
  resolveSettled(runtime);
  await tick();
  assertEquals(idle, false, "whenIdle waits for the low-detail build");
  const before = queue.completed();
  far.lowSummary = { revision: 1 } as unknown as CriticalChunk; // buildLowTerrain ran
  resolveSettled(runtime);
  await waiting;
  assertEquals([queue.pending(), idle], [0, true]);
  assertEquals(queue.completed(), before + 1, "the low-detail build is counted");
  simulation.dispose();
});

Deno.test("open-world-chunks: unloading is pending, a refused low-detail Chunk is not", () => {
  const simulation = createSimulation();
  const world = simulation.world;
  const runtime = openWorldRuntimeOf(world);
  const queue = openWorldChunksQueue(world);
  runtime.active = true;
  const edge = chunkRecordOf(runtime, { x: 6, z: 0 });
  edge.desired = "lowDetail";
  edge.data = "refused"; // outside the Game World: nothing arrives until the centre moves
  assertEquals(queue.pending(), 0);
  const leaving = chunkRecordOf(runtime, { x: 1, z: 0 });
  leaving.contentData = { revision: 1 } as unknown as CriticalChunk;
  leaving.desired = "unloaded";
  assertEquals(queue.pending(), 1, "the teardown still changes completed()");
  simulation.dispose();
});
