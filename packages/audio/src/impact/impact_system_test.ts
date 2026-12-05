import { assert, assertEquals } from "@std/assert";
import type { Entity } from "@toyart/core";
import type { ContactImpactEvent, ImpactBodyInfo } from "../runtime/runtime_types.ts";
import { createAudioTestSimulation, spawnRaw } from "../sources/audio_components_test_support.ts";
import { createFakeCore } from "../sources/fake_audio_test_support.ts";
import { IMPACT_SOUNDS_PER_TICK } from "./impact_mapping.ts";
import { ImpactSounds } from "./impact_system.ts";

const direction = { x: 0, y: 1, z: 0 };

function setup(families: Record<number, string> = {}, dynamic: Set<number> = new Set()) {
  const sim = createAudioTestSimulation();
  const core = createFakeCore();
  const impacts = new ImpactSounds(core);
  const bodies: ImpactBodyInfo = {
    familyOf: (entity) => families[entity.id] ?? null,
    isDynamic: (entity) => dynamic.has(entity.id),
  };
  return { world: sim.world, core, impacts, bodies, families, dynamic };
}

function hit(a: Entity, b: Entity, force: number): ContactImpactEvent {
  return { a, b, force, direction };
}

Deno.test("an impact plays the Surface sound, louder for a harder hit", () => {
  const { world, core, impacts, bodies, families } = setup();
  const floor = spawnRaw(world, { transform: {} });
  const block = spawnRaw(world, { transform: {}, impactSound: {} });
  families[block.id] = "wood";
  impacts.handle(world, [hit(floor, block, 10)], bodies);
  core.fakeContext.currentTime = 1;
  impacts.handle(world, [], bodies);
  impacts.handle(world, [hit(floor, block, 60)], bodies);
  assertEquals(core.plays.length, 2);
  const [soft, hard] = core.plays;
  assertEquals(soft.sound, "sfx.woodClack");
  assert(hard.request.volumeDb! > soft.request.volumeDb!);
  assert(hard.request.playbackRate! > soft.request.playbackRate!);
  assertEquals(soft.request.priority, 128);
  assertEquals(soft.request.spatial!.entity, block);
  assertEquals(soft.request.variation, undefined);
});

Deno.test("Surface variations and sound overrides", () => {
  const { world, core, impacts, bodies, families } = setup();
  const floor = spawnRaw(world, { transform: {} });
  const marble = spawnRaw(world, { transform: {}, impactSound: {} });
  families[marble.id] = "glassMarble";
  const custom = spawnRaw(world, { transform: {}, impactSound: { sound: "sfx.boing" } });
  impacts.handle(world, [hit(floor, marble, 30), hit(floor, custom, 30)], bodies);
  const bySound = Object.fromEntries(core.plays.map((p) => [p.sound, p.request]));
  assertEquals(bySound["sfx.woodClack"].variation, { pitchScale: 1.8, decayScale: 1.5 });
  assertEquals(bySound["sfx.boing"].variation, undefined);
});

Deno.test("a held contact sounds once; it sounds again after falling below minForce", () => {
  const { world, core, impacts, bodies } = setup();
  const floor = spawnRaw(world, { transform: {} });
  const toy = spawnRaw(world, { transform: {}, impactSound: { cooldownMs: 0 } });
  for (let tick = 0; tick < 5; tick++) impacts.handle(world, [hit(floor, toy, 20)], bodies);
  assertEquals(core.plays.length, 1);
  impacts.handle(world, [hit(floor, toy, 1)], bodies);
  impacts.handle(world, [hit(floor, toy, 20)], bodies);
  assertEquals(core.plays.length, 2);
});

Deno.test("the per-Entity cooldown holds back a quick second impact", () => {
  const { world, core, impacts, bodies } = setup();
  const floor = spawnRaw(world, { transform: {} });
  const wall = spawnRaw(world, { transform: {} });
  const toy = spawnRaw(world, { transform: {}, impactSound: { cooldownMs: 90 } });
  impacts.handle(world, [hit(floor, toy, 20)], bodies);
  core.fakeContext.currentTime = 0.05;
  impacts.handle(world, [hit(wall, toy, 20)], bodies);
  assertEquals(core.plays.length, 1, "inside the cooldown");
  core.fakeContext.currentTime = 0.2;
  impacts.handle(world, [hit(floor, toy, 1)], bodies);
  impacts.handle(world, [hit(floor, toy, 20)], bodies);
  assertEquals(core.plays.length, 2);
  // Two contacts of one Entity in one Tick: one sound.
  core.fakeContext.currentTime = 1;
  impacts.handle(world, [], bodies);
  impacts.handle(world, [hit(floor, toy, 20), hit(wall, toy, 30)], bodies);
  assertEquals(core.plays.length, 3);
});

Deno.test("at most eight impact sounds per Tick, strongest first", () => {
  const { world, core, impacts, bodies } = setup();
  const floor = spawnRaw(world, { transform: {} });
  const events: ContactImpactEvent[] = [];
  for (let i = 0; i < 12; i++) {
    const toy = spawnRaw(world, { transform: {}, impactSound: {} });
    events.push(hit(floor, toy, 10 + i));
  }
  impacts.handle(world, events, bodies);
  assertEquals(core.plays.length, IMPACT_SOUNDS_PER_TICK);
  const played = core.plays.map((p) => (p.request.spatial!.entity as Entity).id);
  const strongest = events.slice(-IMPACT_SOUNDS_PER_TICK).reverse().map((e) => e.b.id);
  assertEquals(played, strongest);
});

Deno.test("two bodies with impactSound: the dynamic one, then the softer one sounds", () => {
  const families: Record<number, string> = {};
  const dynamic = new Set<number>();
  const { world, core, impacts, bodies } = setup(families, dynamic);
  const shelf = spawnRaw(world, { transform: {}, impactSound: {} });
  const felt = spawnRaw(world, { transform: {}, impactSound: {} });
  const metal = spawnRaw(world, { transform: {}, impactSound: {} });
  families[shelf.id] = "wood";
  families[felt.id] = "felt";
  families[metal.id] = "paintedMetal";
  dynamic.add(felt.id);
  dynamic.add(metal.id);
  impacts.handle(world, [hit(shelf, metal, 20)], bodies);
  assertEquals(core.plays.at(-1)!.sound, "sfx.bonk", "the static shelf stays quiet");
  impacts.handle(world, [hit(metal, felt, 20)], bodies);
  assertEquals(core.plays.at(-1)!.sound, "sfx.feltThump", "the softer dynamic body");
});
