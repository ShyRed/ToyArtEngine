/**
 * One-way platforms for dynamic bodies (PHY-14; M02 contract §6.2, invariant P6): a box passes up
 * through, lands and rests; axis-locked boxes and cylinder platforms work unchanged; the hook reads
 * only JS caches. Character cases live in `controllers/one_way_character_test.ts` (stream P2).
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { EntityId, Perspective } from "@toyart/core";
import { physicsTestBox, physicsTestRapierSimulation } from "../testing/physics_test_plugin.ts";
import { OneWayHooks } from "./one_way.ts";
import { RapierSlot } from "./rapier_slots.ts";
import type { SolverFlagsEnum } from "./rapier_types.ts";

async function launchThrough(
  shape: "box" | "cylinder",
  perspective: Perspective = "full3d",
): Promise<{ peak: number; rest: number; z: number }> {
  const simulation = await physicsTestRapierSimulation({ perspective });
  const world = simulation.world;
  world.spawn({
    transform: { position: { x: 0, y: 1.9, z: 0.3 } },
    collider: {
      shape: shape === "box"
        ? { kind: "box", size: { x: 3, y: 0.2, z: 3 } }
        : { kind: "cylinder", height: 0.2, radius: 1.5 },
      oneWay: true,
    },
  });
  const box = physicsTestBox(world, { x: 0, y: 0.5, z: 0.3 }, {
    rigidBody: { kind: "dynamic", velocity: { x: 0, y: 9, z: 0 } },
    collider: { shape: { kind: "box", size: { x: 0.5, y: 0.5, z: 0.5 } }, layer: "prop" },
  });
  world.resource("physics").settle();
  let peak = 0;
  for (let tick = 0; tick < 240; tick++) {
    simulation.step(1);
    peak = Math.max(peak, box.transform.position.y);
  }
  const result = { peak, rest: box.transform.position.y, z: box.transform.position.z };
  simulation.dispose();
  return result;
}

Deno.test("a dynamic box passes up through a one-way platform, lands on it and rests", async () => {
  const { peak, rest } = await launchThrough("box");
  assert(peak > 3, `passed through (peak ${peak})`);
  assertAlmostEquals(rest, 2 + 0.25, 0.02);
});

Deno.test("an axis-locked box (sideScroller) uses the one-way rule unchanged", async () => {
  const { peak, rest, z } = await launchThrough("box", "sideScroller");
  assert(peak > 3);
  assertAlmostEquals(rest, 2.25, 0.02);
  assertEquals(z, 0.3, "the lane is kept bit-exactly");
});

Deno.test("any shape can be one-way: a cylinder platform", async () => {
  const { peak, rest } = await launchThrough("cylinder");
  assert(peak > 3);
  assertAlmostEquals(rest, 2.25, 0.02);
});

/** A slot whose Rapier objects throw on any access (a hook touching Rapier fails the test). */
function poisonedSlot(entity: number): RapierSlot {
  const slot = new RapierSlot(entity as EntityId);
  const trap = new Proxy({}, {
    get: () => {
      throw new Error("a hook called into Rapier");
    },
  });
  slot.body = trap as RapierSlot["body"];
  slot.collider = trap as RapierSlot["collider"];
  return slot;
}

Deno.test("the contact hook reads JS caches only and keeps its decision per pair (P6)", () => {
  const platform = poisonedSlot(1);
  platform.kind = "static";
  platform.oneWay = true;
  platform.oneWayTop = 2;
  const box = poisonedSlot(2);
  box.kind = "dynamic";
  const slots = new Map<number, RapierSlot>([[10, platform], [20, box]]);
  const flags: SolverFlagsEnum = { EMPTY: 0, COMPUTE_IMPULSE: 1 };
  const hooks = new OneWayHooks((handle) => slots.get(handle), flags);
  // Rising from below: pass.
  hooks.step = 1;
  box.cacheVy = 3;
  box.cacheBottom = 1.5;
  assertEquals(hooks.filterContactPair(10, 20, 0, 0), 0);
  hooks.endStep();
  // Still reported next step while now falling and above: the sticky decision holds (pass).
  hooks.step = 2;
  box.cacheVy = -1;
  box.cacheBottom = 1.99;
  assertEquals(hooks.filterContactPair(20, 10, 0, 0), 0);
  hooks.endStep();
  // Not reported for a step: forgotten; a new contact from above lands (solid).
  hooks.step = 3;
  hooks.endStep();
  hooks.step = 4;
  assertEquals(hooks.filterContactPair(10, 20, 0, 0), 1);
  assertEquals(hooks.decisions, 1);
  // Pairs without a one-way collider or without a dynamic body are left to Rapier.
  const other = poisonedSlot(3);
  other.kind = "static";
  slots.set(30, other);
  assertEquals(hooks.filterContactPair(20, 30, 0, 0), 1);
  assertEquals(hooks.filterIntersectionPair(10, 20, 0, 0), true);
});
