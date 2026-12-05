/**
 * The impact System shell (M14 contract §12): physics `contactImpact` events become Entity
 * events for the audio runtime (gone Entities skipped, records pooled), with body facts from
 * `mesh.family` and `rigidBody.kind`; forwarded every Tick, and played through the runtime.
 *
 * @module
 */

import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { createSimulation, type Entity, type EntityId, type World } from "@toyart/core";
import type { ContactImpactEvent, ImpactBodyInfo } from "@toyart/audio";
import { createPhysicsPlugin } from "@toyart/physics";
import { createRenderPlugin } from "@toyart/render";
import { IMPACT_BODY_INFO, ImpactGlue } from "./audio_impact_glue.ts";
import { runningAudio, stepFrames } from "./audio_test_kit.ts";

function raw(a: number | null, b: number | null, force: number) {
  return {
    a: a as EntityId | null,
    b: b as EntityId | null,
    force,
    direction: { x: 0, y: 1, z: 0 },
  };
}

function recordingAudio() {
  const calls: {
    events: ContactImpactEvent[];
    copies: { a: number; b: number; force: number }[];
  }[] = [];
  return {
    calls,
    audio: {
      handleImpacts(_world: World, events: readonly ContactImpactEvent[], _bodies: ImpactBodyInfo) {
        calls.push({
          events: [...events],
          copies: events.map((event) => ({ a: event.a.id, b: event.b.id, force: event.force })),
        });
      },
    },
  };
}

Deno.test("events become Entity events; gone Entities are skipped; empty Ticks still forward", () => {
  const simulation = createSimulation();
  const world = simulation.world;
  const floor = world.spawn({});
  const block = world.spawn({});
  const gone = world.spawn({});
  world.despawn(gone);
  const glue = new ImpactGlue();
  const { calls, audio } = recordingAudio();
  glue.forward(world, [
    raw(floor.id, block.id, 40),
    raw(gone.id, block.id, 9),
    raw(null, floor.id, 3),
  ], audio);
  glue.forward(world, [], audio);
  glue.forward(world, [raw(block.id, floor.id, 12)], audio);
  assertEquals(calls.map((call) => call.copies), [
    [{ a: floor.id, b: block.id, force: 40 }],
    [],
    [{ a: block.id, b: floor.id, force: 12 }],
  ]);
  assertStrictEquals(calls[0].events[0], calls[2].events[0], "the event record is pooled");
  assertStrictEquals(calls[2].events[0].a, block as Entity);
  simulation.dispose();
});

Deno.test("body facts come from mesh.family and rigidBody.kind", () => {
  const simulation = createSimulation({
    plugins: [createPhysicsPlugin(), createRenderPlugin({ mode: "headless" })],
  });
  const world = simulation.world;
  const felt = world.spawn({ mesh: { family: "felt" }, rigidBody: { kind: "dynamic" } });
  const bare = world.spawn({ rigidBody: { kind: "fixed" } });
  assertEquals(IMPACT_BODY_INFO.familyOf(felt), "felt");
  assertEquals(IMPACT_BODY_INFO.familyOf(bare), null);
  assertEquals(IMPACT_BODY_INFO.isDynamic(felt), true);
  assertEquals(IMPACT_BODY_INFO.isDynamic(bare), false);
  simulation.dispose();
});

Deno.test("a forwarded wood impact plays sfx.woodClack through the runtime", async () => {
  const { simulation, audio, context } = runningAudio();
  const world = simulation.world;
  const floor = world.spawn({ transform: {} });
  const block = world.spawn({ transform: {}, impactSound: { surface: "wood" } });
  const plays: string[] = [];
  audio.onVoiceStart((voice) => plays.push(voice.key));
  new ImpactGlue().forward(world, [raw(floor.id, block.id, 40)], audio);
  await stepFrames(simulation, 6);
  assert(context.nodesOf("bufferSource").length >= 1);
  assertEquals(plays, ["sfx.woodClack"]);
  simulation.dispose();
});
