/**
 * Failure recovery (M02 contract §7.5, §4.11): a Rapier throw logs TAE6004, rebuilds every body from
 * Component data at the same poses, synthesizes "disabled" exits (overlaps re-enter after the settle
 * step), and every step, the post-rebuild settle included, passes the queue and the hooks object. A
 * second failure within 60 Ticks rethrows (TAE1107 under the "throw" policy).
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError, type Simulation } from "@toyart/core";
import type { RapierBackend } from "./backend/rapier_backend.ts";
import type { RapierWorld } from "./backend/rapier_types.ts";
import type { PhysicsWorldState } from "./physics_world_state.ts";
import {
  physicsTestBox,
  physicsTestEventLog,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "./testing/physics_test_plugin.ts";

function backendOf(simulation: Simulation): RapierBackend {
  return (simulation.world.resource("physics") as PhysicsWorldState).backend as RapierBackend;
}

/** Make the current Rapier World's next step throw like a WASM panic. */
function poisonNextStep(world: RapierWorld): void {
  world.step = () => {
    throw new WebAssembly.RuntimeError("unreachable");
  };
}

Deno.test("a Rapier throw is recovered: TAE6004, same poses, disabled exits, re-entry", async () => {
  const logs = captureLogs();
  const proto = Object.getPrototypeOf(backendOf(await physicsTestRapierSimulation()).world);
  const original = proto.step;
  const calls: [boolean, boolean][] = [];
  proto.step = function (this: RapierWorld, queue?: unknown, hooks?: unknown) {
    calls.push([queue !== undefined, hooks !== undefined]);
    return original.call(this, queue, hooks);
  };
  try {
    const simulation = await physicsTestRapierSimulation();
    const world = simulation.world;
    physicsTestFloor(world);
    const box = physicsTestBox(world, { x: 0, y: 0.5, z: 0 });
    const sensor = world.spawn({
      transform: { position: { x: 0, y: 0.5, z: 0 } },
      collider: {
        shape: { kind: "box", size: { x: 3, y: 3, z: 3 } },
        sensor: true,
        layer: "trigger",
      },
    });
    world.resource("physics").settle();
    const entered = physicsTestEventLog(world, "triggerEntered");
    const exited = physicsTestEventLog(world, "triggerExited");
    simulation.step(30);
    entered.collect(simulation.time.tick);
    const before = { ...box.transform.position };
    const oldWorld = backendOf(simulation).world;
    poisonNextStep(oldWorld);
    simulation.step(1);
    exited.collect(simulation.time.tick);
    entered.collect(simulation.time.tick);
    assertEquals(logs.records.filter((r) => r.code === "TAE6004").length, 1);
    assert(backendOf(simulation).world !== oldWorld, "a fresh Rapier World");
    assertAlmostEquals(box.transform.position.x, before.x, 1e-3);
    assertAlmostEquals(box.transform.position.y, before.y, 1e-2);
    simulation.step(2);
    exited.collect(simulation.time.tick);
    entered.collect(simulation.time.tick);
    assertEquals(exited.events.map((e) => e.event), [
      { trigger: sensor.id, other: box.id, reason: "disabled" },
    ]);
    assertEquals(entered.events.length, 2, "entered, then re-entered after the rebuild");
    assert(
      calls.length > 30 && calls.every(([q, h]) => q && h),
      "every step passes queue and hooks",
    );
    simulation.dispose();
  } finally {
    proto.step = original;
    logs.dispose();
  }
});

Deno.test("a Rapier throw in a character move is recovered too (TAE6004, not TAE1107)", async () => {
  const logs = captureLogs();
  try {
    const simulation = await physicsTestRapierSimulation();
    const world = simulation.world;
    physicsTestFloor(world);
    const character = world.spawn({
      transform: { position: { x: 0, y: 0.51, z: 0 } },
      characterController: {},
    });
    world.resource("physics").settle();
    simulation.step(5);
    const kcc = backendOf(simulation).slotOf(character.id)!.kcc!;
    kcc.computeColliderMovement = () => {
      throw new WebAssembly.RuntimeError("unreachable");
    };
    simulation.step(1);
    assertEquals(logs.records.filter((r) => r.code === "TAE6004").length, 1);
    assert(backendOf(simulation).slotOf(character.id)!.kcc !== kcc, "rebuilt with a fresh KCC");
    simulation.step(5);
    assertAlmostEquals(character.transform!.position.y, 0.51, 0.02);
    assert(character.characterState!.grounded, "still standing after the rebuild");
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});

Deno.test("a second failure within 60 Ticks rethrows (TAE1107 under the throw policy)", async () => {
  const logs = captureLogs();
  try {
    const simulation = await physicsTestRapierSimulation();
    physicsTestBox(simulation.world, { x: 0, y: 1, z: 0 });
    poisonNextStep(backendOf(simulation).world);
    simulation.step(1);
    poisonNextStep(backendOf(simulation).world);
    const error = assertThrows(() => simulation.step(1));
    assert(isToyArtError(error, "TAE1107"));
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});
