/**
 * Shaft motes and shaft params (REN-34; M21 contract §6.3): `shaftMotes` inside each card or in
 * front of the camera, deterministic, density from `shafts.motes × strength`, reduced motion
 * stills them.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { definePlugin, type World } from "@toyart/core";
import { ShaftCard } from "../../components/shaft_card.ts";
import { styleFixture } from "../../materials/style_state_fixture.ts";
import { renderableSimulation } from "../particles/renderable_test_kit.ts";
import type { ParticleSpawnRequest } from "../particles/particle_system.ts";
import type { SyncFrame } from "../render_sync_types.ts";
import { createShaftParams, shaftParamsFromVector } from "./shaft_params.ts";
import { hash3, MOTES_PER_SHAFT, perpendiculars, ShaftMotes } from "./shaft_motes.ts";
import type { ShaftCardEntity } from "./shaft_cards.ts";

const FIXED_DELTA = 1 / 60;
const ORIGIN = { x: 0, y: 0, z: 0 };

function setup() {
  const sim = renderableSimulation([
    definePlugin({
      name: "shaftCardTest",
      doc: "The shaftCard Component.",
      components: [ShaftCard],
    }),
  ]);
  const cards = sim.world.query({ with: ["transform", "shaftCard"] })
    .entities as readonly ShaftCardEntity[];
  const spawned: ParticleSpawnRequest[] = [];
  const motes = new ShaftMotes(cards, {
    spawnOne: (_world, request) => spawned.push({ ...request }),
  }, FIXED_DELTA);
  const run = (world: World, ticks: number) => {
    for (let tick = 0; tick <= ticks; tick++) {
      motes.emit(world, { tick, alpha: 0, origin: ORIGIN } as unknown as SyncFrame);
    }
  };
  return { sim, motes, spawned, run };
}

Deno.test("shaft motes: every card holds about MOTES_PER_SHAFT · density motes inside it", () => {
  const { sim, motes, spawned, run } = setup();
  sim.world.spawn({
    transform: { position: { x: 10, y: 0, z: 0 } },
    shaftCard: { size: { x: 2, y: 8 }, seed: 7 },
  });
  motes.inputs.mode = "cards";
  motes.inputs.density = 0.5;
  run(sim.world, 600); // 10 s: two mote lives
  const expected = MOTES_PER_SHAFT * 0.5 * 2;
  assert(Math.abs(spawned.length - expected) <= 1, `${spawned.length} vs ${expected}`);
  for (const mote of spawned) {
    assertEquals(mote.preset, "shaftMotes");
    assert(mote.y >= 0 && mote.y <= 8, `${mote.y}`);
    assert(Math.abs(mote.x - 10) <= 1 && Math.abs(mote.z) <= 1);
    assertEquals(mote.velocityScale, 1);
  }
});

Deno.test("shaft motes: the same Ticks spawn the same motes (replays, captures)", () => {
  const a = setup(), b = setup();
  for (const { sim, motes } of [a, b]) {
    sim.world.spawn({ transform: {}, shaftCard: { seed: 3 } });
    motes.inputs.mode = "cards";
    motes.inputs.density = 1;
  }
  a.run(a.sim.world, 120);
  b.run(b.sim.world, 120);
  assertEquals(a.spawned, b.spawned);
  assert(a.spawned.length > 0);
});

Deno.test("shaft motes: none when off or at density 0; god rays fill the air ahead when in view", () => {
  const { sim, motes, spawned, run } = setup();
  sim.world.spawn({ transform: {}, shaftCard: {} });
  motes.inputs.mode = "off";
  motes.inputs.density = 1;
  run(sim.world, 120);
  assertEquals(spawned.length, 0);
  const rays = setup();
  rays.motes.inputs.mode = "godRays";
  rays.motes.inputs.density = 1;
  rays.motes.inputs.sunInView = 0;
  rays.run(rays.sim.world, 120);
  assertEquals(rays.spawned.length, 0, "light out of view");
  rays.motes.inputs.sunInView = 1;
  rays.motes.inputs.forward.z = -1;
  for (let tick = 121; tick <= 600; tick++) {
    rays.motes.emit(rays.sim.world, { tick, alpha: 0, origin: ORIGIN } as unknown as SyncFrame);
  }
  assert(rays.spawned.length > 0);
  for (const mote of rays.spawned) assert(mote.z < 0, "in front of the camera");
});

Deno.test("shaft motes: reduced motion spawns still motes, still visible", () => {
  const { sim, motes, spawned, run } = setup();
  sim.world.spawn({ transform: {}, shaftCard: {} });
  motes.inputs.mode = "cards";
  motes.inputs.density = 1;
  motes.inputs.velocityScale = 0;
  run(sim.world, 300);
  assert(spawned.length > 0);
  assert(spawned.every((mote) => mote.velocityScale === 0));
});

Deno.test("shaft params: read from the style; the reduceMotion layer stills the motes", () => {
  const { style } = styleFixture("diorama");
  const params = shaftParamsFromVector(style.vector, createShaftParams());
  assertAlmostEquals(params.strength, 0.3, 1e-6);
  assertAlmostEquals(params.motes, 0.2, 1e-6);
  assertEquals(params.moteVelocityScale, 1);
  const { simulation, style: reduced } = styleFixture("diorama");
  reduced.push("reduceMotion");
  simulation.step(1);
  assertEquals(shaftParamsFromVector(reduced.vector, createShaftParams()).moteVelocityScale, 0);
});

Deno.test("perpendiculars and hash3: orthonormal frames, stable positive hashes", () => {
  const side = { x: 0, y: 0, z: 0 }, depth = { x: 0, y: 0, z: 0 };
  for (const axis of [{ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0.6, y: 0.8, z: 0 }]) {
    perpendiculars(axis, side, depth);
    assertAlmostEquals(Math.hypot(side.x, side.y, side.z), 1, 1e-9);
    assertAlmostEquals(Math.hypot(depth.x, depth.y, depth.z), 1, 1e-9);
    assertAlmostEquals(side.x * axis.x + side.y * axis.y + side.z * axis.z, 0, 1e-9);
    assertAlmostEquals(depth.x * side.x + depth.y * side.y + depth.z * side.z, 0, 1e-9);
  }
  assertEquals(hash3(1, 2, 3), hash3(1, 2, 3));
  assert(hash3(1, 2, 3) !== hash3(1, 2, 4));
  assert(hash3(0, 0, 0) > 0);
});
