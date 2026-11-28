/**
 * The physics Plugin (PHY-01; M02 contract §4.1, §4.9, §4.11): the final schedule, the not-ready
 * path (TAE6001 once), TAE6002 from a failing backend factory (and a retry that succeeds), and a
 * load that resolves after dispose freeing what it created.
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs, createSimulation, isToyArtError, type ToyArtError } from "@toyart/core";
import type { PhysicsBackendFactory } from "./backend/physics_backend.ts";
import { FakeBackend } from "./testing/fake_backend.ts";
import {
  createPhysicsPluginWithBackend,
  physicsTestFailingBackend,
  physicsTestFloor,
  physicsTestSimulation,
} from "./testing/physics_test_plugin.ts";
import { resolvePhysicsOptions } from "./physics_options.ts";

Deno.test("the physics Systems run in their final phases, labels and order", async () => {
  const simulation = await physicsTestSimulation({ load: true });
  const systems = simulation.registry.systems().filter((s) => s.plugin === "physics");
  const byName = new Map(systems.map((s) => [s.name, s]));
  for (const name of ["physics.sync", "physics.controllers", "physics.step"]) {
    assertEquals(byName.get(name)?.phase, "tick", name);
    assertEquals([...byName.get(name)!.labels].sort(), ["phaseEnd", "physics"], name);
  }
  assertEquals(byName.get("physics.writeback")?.phase, "postTick");
  assertEquals(byName.get("physics.writeback")?.labels, ["physicsWriteback"]);
  assertEquals(byName.get("physics.debugDraw")?.phase, "postTick");
  const table = simulation.describeSchedule();
  const order = ["physics.sync", "physics.controllers", "physics.step"].map((n) =>
    table.indexOf(n)
  );
  assert(order[0] < order[1] && order[1] < order[2], table);
  assert(table.indexOf("physics.writeback") < table.indexOf("physics.debugDraw"));
  simulation.dispose();
});

Deno.test("Ticks before load simulate no physics and log TAE6001 once", async () => {
  const logs = captureLogs();
  try {
    const simulation = await physicsTestSimulation({ load: false });
    const world = simulation.world;
    const box = world.spawn({
      transform: { position: { x: 0, y: 5, z: 0 } },
      collider: { shape: { kind: "box" } },
      rigidBody: { kind: "dynamic" },
    });
    simulation.step(3);
    assertEquals(box.transform.position.y, 5, "nothing moved");
    assertEquals(world.resource("physics").ready, false);
    assertEquals(
      world.resource("physics").raycast({ x: 0, y: 9, z: 0 }, { x: 0, y: -1, z: 0 }, 9),
      null,
    );
    assertEquals(logs.records.filter((r) => r.code === "TAE6001").length, 1);
    await simulation.load();
    assertEquals(world.resource("physics").ready, true);
    simulation.step(1);
    assert(box.transform.position.y < 5, "the body built at load falls");
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});

Deno.test("a failing backend factory rejects load with TAE6002 and its cause", async () => {
  const cause = new Error("wasm compile blocked");
  const simulation = await physicsTestSimulation({
    createBackend: physicsTestFailingBackend(cause),
  });
  const error = await assertRejects(() => simulation.load()) as ToyArtError;
  assert(isToyArtError(error, "TAE6002"));
  assertEquals(error.cause, cause);
  simulation.dispose();
});

Deno.test("a load that failed with TAE6002 can be retried and then gets its backend", async () => {
  let calls = 0;
  const flaky: PhysicsBackendFactory = (options, fixedDelta) => {
    calls += 1;
    if (calls === 1) return physicsTestFailingBackend()(options, fixedDelta);
    return Promise.resolve(new FakeBackend(options, fixedDelta));
  };
  const simulation = createSimulation({ plugins: [createPhysicsPluginWithBackend({}, flaky)] });
  const error = await assertRejects(() => simulation.load()) as ToyArtError;
  assert(isToyArtError(error, "TAE6002"));
  assertEquals(simulation.world.resource("physics").ready, false);
  await simulation.load();
  assertEquals(calls, 2, "the factory ran again");
  assertEquals(simulation.world.resource("physics").ready, true);
  simulation.dispose();
});

Deno.test("a factory throwing a plain error is wrapped into TAE6002", async () => {
  const plain: PhysicsBackendFactory = () => Promise.reject(new TypeError("boom"));
  const simulation = createSimulation({ plugins: [createPhysicsPluginWithBackend({}, plain)] });
  const error = await assertRejects(() => simulation.load()) as ToyArtError;
  assert(isToyArtError(error, "TAE6002"));
  assert(error.cause instanceof TypeError);
  simulation.dispose();
});

Deno.test("a load that resolves after dispose frees the backend it created", async () => {
  let resolveFactory!: () => void;
  let created: FakeBackend | null = null;
  let disposed = 0;
  const slow: PhysicsBackendFactory = (options, fixedDelta) =>
    new Promise((resolve) => {
      resolveFactory = () => {
        created = new FakeBackend(options, fixedDelta);
        const dispose = created.dispose.bind(created);
        created.dispose = () => {
          disposed++;
          dispose();
        };
        resolve(created);
      };
    });
  const simulation = createSimulation({ plugins: [createPhysicsPluginWithBackend({}, slow)] });
  physicsTestFloor(simulation.world);
  const loading = simulation.load();
  simulation.dispose();
  resolveFactory();
  await loading;
  assert(created !== null);
  assertEquals(disposed, 1);
});

Deno.test("options are validated when the Plugin is created", () => {
  let thrown: unknown;
  try {
    createPhysicsPluginWithBackend({ solverIterations: 0 }, physicsTestFailingBackend());
  } catch (error) {
    thrown = error;
  }
  assert(isToyArtError(thrown, "TAE6003"));
  assertEquals(resolvePhysicsOptions({ solverIterations: 8 }).solverIterations, 8);
});
