/**
 * Skeleton tests of @toyart/physics (M02 contract §16.1 stream 0): the public surface, the Plugin's
 * registrations and final schedule, load through an injected backend, and the per-mode defaults.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { createData, isToyArtError } from "@toyart/core";
import {
  CHARACTER_DEFAULTS,
  CharacterController,
  createPhysicsPlugin,
  DEFAULT_COLLISION_LAYERS,
  DEFAULT_IGNORED_LAYER_PAIRS,
  defaultPhysicsOptions,
  physicsErrors,
  physicsInfo,
} from "./mod.ts";
import {
  physicsTestFailingBackend,
  physicsTestSimulation,
} from "./src/testing/physics_test_plugin.ts";

Deno.test("physicsInfo describes @toyart/physics depending on core only", () => {
  assertEquals(physicsInfo.name, "@toyart/physics");
  assertEquals(physicsInfo.dependsOn, ["@toyart/core"]);
});

Deno.test("createPhysicsPlugin registers the physics Components, events and Resource", async () => {
  const simulation = await physicsTestSimulation();
  const registry = simulation.registry;
  for (
    const name of [
      "rigidBody",
      "collider",
      "characterController",
      "characterState",
      "characterIntent",
      "platformPath",
      "joint",
    ]
  ) {
    assert(registry.component(name) !== undefined, name);
  }
  assertEquals(simulation.world.resource("physics").ready, false);
  assertEquals(simulation.world.resource("physics").layers, [...DEFAULT_COLLISION_LAYERS]);
  simulation.dispose();
  assertEquals(createPhysicsPlugin().name, "physics");
});

Deno.test("the physics Systems are in their final §4.9 schedule", async () => {
  const simulation = await physicsTestSimulation();
  const rows = simulation.describeSchedule().split("\n").filter((row) => row.includes("physics."));
  // Without other Plugins core.hierarchy is postTick 1, so compare without the position column.
  const withoutPosition = (row: string) =>
    row.replace(/\s+\d+\s+/, " ").replace(/\s+/g, " ").trim();
  assertEquals(rows.map(withoutPosition), [
    "tick physics.sync physics",
    "tick physics.controllers physics after physics.sync",
    "tick physics.step physics after physics.controllers",
    "postTick physics.writeback physics",
    "postTick physics.debugDraw physics after physics.writeback",
    // Since M08 (§15.2): the debug view while Ticks are held.
    "preRender physics.debugHeld physics",
  ]);
  simulation.dispose();
});

Deno.test("load() creates the backend through the injected factory", async () => {
  const simulation = await physicsTestSimulation({ load: true });
  assertEquals(simulation.world.resource("physics").ready, true);
  simulation.dispose();
});

Deno.test("a failing backend factory rejects load() with TAE6002", async () => {
  const cause = new Error("no wasm");
  const simulation = await physicsTestSimulation({
    createBackend: physicsTestFailingBackend(cause),
  });
  const error = await assertRejects(() => simulation.load());
  assert(isToyArtError(error, "TAE6002"));
  assertEquals(error.cause, cause);
  assertEquals(simulation.world.resource("physics").ready, false);
  simulation.dispose();
});

Deno.test("a non-ToyArtError from the factory is wrapped in TAE6002 with cause", async () => {
  const cause = new TypeError("bad module");
  const simulation = await physicsTestSimulation({ createBackend: () => Promise.reject(cause) });
  const error = await assertRejects(() => simulation.load());
  assert(isToyArtError(error, "TAE6002"));
  assertEquals(error.cause, cause);
  simulation.dispose();
});

Deno.test("CHARACTER_DEFAULTS per mode equal createData with that mode", () => {
  for (const mode of ["platformer", "topDown", "thirdPerson"] as const) {
    assertEquals(
      CHARACTER_DEFAULTS[mode],
      createData(CharacterController.fields, { movement: { mode } }),
      mode,
    );
  }
});

Deno.test("CHARACTER_DEFAULTS carry the per-mode knob table", () => {
  const { platformer, topDown, thirdPerson } = CHARACTER_DEFAULTS;
  assertEquals(
    [platformer, topDown, thirdPerson].map((d) => [
      d.movement.mode,
      d.movement.ground.maxSpeed,
      d.movement.jump.enabled,
      d.movement.jump.height,
      d.movement.dash.enabled,
      d.movement.wall.enabled,
    ]),
    [
      ["platformer", 7, true, 2.0, false, true],
      ["topDown", 6, false, 1.2, true, false],
      ["thirdPerson", 6, true, 1.8, false, false],
    ],
  );
  assertEquals(platformer.movement.jump.bufferTime, 0.12);
  assertEquals(platformer.movement.jump.coyoteTime, 0.1);
  assertEquals([platformer.height, platformer.radius, platformer.mass], [1.0, 0.3, 40]);
});

Deno.test("the layer defaults and option defaults match the contract", () => {
  assertEquals([...DEFAULT_COLLISION_LAYERS], [
    "world",
    "player",
    "npc",
    "prop",
    "pickup",
    "trigger",
  ]);
  assertEquals(DEFAULT_IGNORED_LAYER_PAIRS.length, 6);
  assertEquals(defaultPhysicsOptions.maxContactEventsPerTick, 64);
  assertEquals(defaultPhysicsOptions.cameraBlockingLayers, ["world"]);
  assert(isToyArtError(physicsErrors.physicsNotReady({ tick: 0 }), "TAE6001"));
});
