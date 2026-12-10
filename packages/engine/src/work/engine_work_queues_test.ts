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
  openWorldRuntimeOf,
  resolveSettled,
} from "../open_world/open_world_runtime.ts";
import { levelWarmUpQueue, openWorldChunksQueue, toyFiguresQueue } from "./engine_work_queues.ts";
import type { World } from "@toyart/core";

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
