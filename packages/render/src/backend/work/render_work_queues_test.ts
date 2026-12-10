/**
 * The render Work Queues of a backend (QA-24, M24 contract §3.4): names in order, each forwarding
 * `pending`, `completed` and `whenIdle` to its owner, and registration with unregistering.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createCountedQueue, createSimulation } from "@toyart/core";
import type { GeneratedContent } from "../generated/generated_content.ts";
import { SceneCompileLock } from "../post/scene_compile_lock.ts";
import type { VisualMembers } from "../visual_members.ts";
import { registerRenderWorkQueues, type RenderWorkOwners } from "./render_work_queues.ts";

function owners(): RenderWorkOwners & { idle: string[] } {
  const idle: string[] = [];
  const generated = {
    workPending: 2,
    completed: 7,
    whenIdle: () => {
      idle.push("generated");
      return Promise.resolve();
    },
  } as unknown as GeneratedContent;
  const visual = {
    bakes: { workQueue: createCountedQueue("texture-bakes") },
    impostors: { workQueue: createCountedQueue("impostor-bakes") },
    grass: { workQueue: createCountedQueue("grass-heights") },
  } as unknown as VisualMembers;
  const quality = {
    busy: true,
    completed: 3,
    whenIdle: () => {
      idle.push("quality");
      return Promise.resolve();
    },
  };
  return { generated, visual, compiles: new SceneCompileLock(), quality, idle };
}

Deno.test("a backend registers its render queues in order and unregisters them", async () => {
  const simulation = createSimulation();
  const work = simulation.world.resource("workQueues");
  const parts = owners();
  const unregister = registerRenderWorkQueues(simulation.world, parts);
  assertEquals(work.list().map((queue) => queue.name), [
    "generated-content",
    "texture-bakes",
    "impostor-bakes",
    "grass-heights",
    "scene-compiles",
    "quality-switch",
  ]);
  const snapshot = work.pendingWork().queues;
  assertEquals(snapshot["generated-content"], { pending: 2, completed: 7 });
  assertEquals(snapshot["scene-compiles"], { pending: 0, completed: 0 });
  assertEquals(snapshot["quality-switch"], { pending: 1, completed: 3 });
  const byName = new Map(work.list().map((queue) => [queue.name, queue]));
  await byName.get("generated-content")!.whenIdle();
  await byName.get("quality-switch")!.whenIdle();
  assertEquals(parts.idle, ["generated", "quality"]);
  unregister();
  assertEquals(work.list(), []);
  simulation.dispose();
});

Deno.test("scene-compiles counts background compiles, not a capture's own compile (M24 §3.4 note (CI))", async () => {
  const simulation = createSimulation();
  const work = simulation.world.resource("workQueues");
  const parts = owners();
  registerRenderWorkQueues(simulation.world, parts);
  const captureCompile = parts.compiles.run(() => Promise.resolve(), { queueWork: false });
  assertEquals(work.pendingWork().queues["scene-compiles"], { pending: 0, completed: 0 });
  await captureCompile;
  assertEquals(work.pendingWork().queues["scene-compiles"], { pending: 0, completed: 0 });
  const levelCompile = parts.compiles.run(() => Promise.resolve());
  assertEquals(work.pendingWork().queues["scene-compiles"], { pending: 1, completed: 0 });
  await levelCompile;
  assertEquals(work.pendingWork().queues["scene-compiles"], { pending: 0, completed: 1 });
  simulation.dispose();
});
