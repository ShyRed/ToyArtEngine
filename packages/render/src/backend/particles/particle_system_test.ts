/**
 * The particle system (REN-15, §9.3): births at `particleBurst.tick`, emitters per elapsed Tick, the
 * ring buffer drawn to its high-water mark, capacity per Quality Preset, TAE2011 rate limit,
 * deterministic spawn records, colors from the Palette Vector, TAE2012.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import {
  captureLogs,
  definePlugin,
  defineSystem,
  isToyArtError,
  type Simulation,
  type World,
} from "@toyart/core";
import { oklabToLinearSrgb } from "@toyart/style";
import { emitParticles } from "../../particles/particle_burst.ts";
import { PARTICLE_PRESETS, type ParticlePresetName } from "../../particles/particle_presets.ts";
import { qualitySettings } from "../../quality.ts";
import { ParticleSystem } from "./particle_system.ts";
import {
  recordingMaterials,
  renderableSimulation,
  scene,
  syncFrame,
  three,
} from "./renderable_test_kit.ts";

const FIXED_DELTA = 1 / 60;

/** A Plugin whose tick System calls `emitParticles` at the given Ticks. */
function burstsAt(schedule: Readonly<Record<number, ParticlePresetName>>, count = 0) {
  return definePlugin({
    name: "testBursts",
    doc: "Emits particle bursts at fixed Ticks.",
    systems: {
      emit: defineSystem({
        phase: "tick",
        doc: "Emits the scheduled bursts.",
        run(world: World, { time }) {
          const preset = schedule[time.tick];
          if (preset !== undefined) emitParticles(world, preset, { x: 1, y: 2, z: 3 }, { count });
        },
      }),
    },
  });
}

function system(sim: Simulation, level: "low" | "medium" | "high" = "high"): ParticleSystem {
  return new ParticleSystem(
    three,
    sim.world,
    scene(),
    recordingMaterials(),
    qualitySettings(level),
  );
}

function births(particles: ParticleSystem, preset: ParticlePresetName): number[] {
  const definition = PARTICLE_PRESETS[preset];
  const ring = particles.meshes.meshFor(definition.shape, definition.material).ring;
  const out: number[] = [];
  for (let slot = 0; slot < ring.count; slot++) out.push(ring.read(slot, "start", 3));
  return out;
}

Deno.test("bursts are born at their own Tick when 30 Ticks run before one Frame", () => {
  const sim = renderableSimulation([burstsAt({ 12: "collectBurst", 20: "collectBurst" }, 3)]);
  const particles = system(sim);
  sim.step(30);
  particles.update(sim.world, syncFrame(sim));
  const born = births(particles, "collectBurst");
  assertEquals(born.length, 6);
  for (const birth of born.slice(0, 3)) assertAlmostEquals(birth, 12 * FIXED_DELTA, 1e-6);
  for (const birth of born.slice(3)) assertAlmostEquals(birth, 20 * FIXED_DELTA, 1e-6);
  particles.dispose();
});

Deno.test("a burst read after its life has passed spawns nothing", () => {
  // landingPuff lives 0.35 s = 21 Ticks; read 25 Ticks after it was emitted.
  const sim = renderableSimulation([burstsAt({ 5: "landingPuff" }, 4)]);
  const particles = system(sim);
  sim.step(30);
  particles.update(sim.world, syncFrame(sim));
  assertEquals(births(particles, "landingPuff").length, 0);
  particles.dispose();
});

Deno.test("emitters spawn per elapsed Tick with that Tick's birth time", () => {
  const sim = renderableSimulation();
  const particles = system(sim);
  particles.update(sim.world, syncFrame(sim)); // first Frame: no backfill
  sim.world.spawn({
    transform: { position: { x: 0, y: 1, z: 0 } },
    particleEmitter: { preset: "smoke", rate: 30 }, // one particle every 2 Ticks
  });
  sim.step(10);
  particles.update(sim.world, syncFrame(sim));
  const born = births(particles, "smoke");
  assertEquals(born.length, 5);
  born.forEach((birth, i) => assertAlmostEquals(birth, (2 * i + 1) * FIXED_DELTA, 1e-6));
  sim.step(4);
  particles.update(sim.world, syncFrame(sim));
  assertEquals(births(particles, "smoke").length, 7);
  particles.dispose();
});

Deno.test("ring buffer: drawn to its high-water mark; after a wrap dead slots stay and collapse", () => {
  const sim = renderableSimulation([burstsAt({ 1: "confetti", 2: "confetti" }, 10)]);
  const particles = system(sim);
  particles.setCapacity(16, 1);
  const mesh = particles.meshes.meshFor("quad", "paper");
  const logs = captureLogs(); // the wrap overwrites live particles: TAE2011 (tested below)
  sim.step(1);
  particles.update(sim.world, syncFrame(sim));
  assertEquals(mesh.mesh.count, 0, "nothing before the first burst");
  sim.step(1);
  particles.update(sim.world, syncFrame(sim));
  assertEquals(mesh.mesh.count, 10);
  sim.step(1);
  particles.update(sim.world, syncFrame(sim));
  assertEquals(mesh.mesh.count, 16, "high-water mark, capped at capacity");
  assertEquals(mesh.ring.dirtyCount, 0, "uploaded");
  // Slots 0..3 were overwritten by the second burst (wrap); 4..9 still hold the first burst.
  const birth = (slot: number) => mesh.ring.read(slot, "start", 3);
  for (let slot = 0; slot < 4; slot++) assertAlmostEquals(birth(slot), 2 * FIXED_DELTA, 1e-6);
  for (let slot = 4; slot < 10; slot++) assertAlmostEquals(birth(slot), FIXED_DELTA, 1e-6);
  // 2 s later every record is dead, but the draw range stays (the vertex stage collapses them).
  sim.step(120);
  particles.update(sim.world, syncFrame(sim));
  assertEquals(mesh.mesh.count, 16);
  assertEquals(mesh.ring.liveCount((sim.time.tick + 1) * FIXED_DELTA), 0);
  logs.dispose();
  particles.dispose();
});

Deno.test("capacity and count multiplier follow the Quality Preset", () => {
  for (const level of ["low", "medium", "high"] as const) {
    const sim = renderableSimulation([burstsAt({ 0: "confetti" }, 40)]);
    const particles = system(sim, level);
    const settings = qualitySettings(level);
    for (const mesh of particles.meshes.meshes) {
      assertEquals(mesh.ring.capacity, settings.particleCapacity);
    }
    sim.step(1);
    particles.update(sim.world, syncFrame(sim));
    assertEquals(
      births(particles, "confetti").length,
      Math.round(40 * settings.particleMultiplier),
    );
    particles.dispose();
  }
});

Deno.test("TAE2011: overwriting live particles warns at most once per 5 s of Tick time", () => {
  const schedule: Record<number, ParticlePresetName> = {};
  for (let tick = 0; tick < 400; tick += 10) schedule[tick] = "confetti";
  const sim = renderableSimulation([burstsAt(schedule, 30)]);
  const particles = system(sim);
  particles.setCapacity(16, 1);
  const logs = captureLogs();
  try {
    for (let frame = 0; frame < 40; frame++) {
      sim.step(10);
      particles.update(sim.world, syncFrame(sim));
    }
    // 400 Ticks = 6.7 s: a warning at the first overflow and one more after 5 s.
    const warnings = logs.records.filter((record) => record.code === "TAE2011");
    assertEquals(warnings.length, 2);
    assert(warnings[0].message.includes("16"));
  } finally {
    logs.dispose();
    particles.dispose();
  }
});

Deno.test("spawn records are deterministic per Tick (two Games, same bursts)", () => {
  const run = () => {
    const sim = renderableSimulation([burstsAt({ 3: "confetti", 4: "collectBurst", 7: "smoke" })]);
    const particles = system(sim);
    sim.step(5);
    particles.update(sim.world, syncFrame(sim));
    sim.step(5);
    particles.update(sim.world, syncFrame(sim));
    const arrays = particles.meshes.meshes.map((mesh) => [...mesh.ring.data]);
    particles.dispose();
    return arrays;
  };
  assertEquals(run(), run());
});

Deno.test("colors come from the Palette Vector at spawn; vfx scales are baked in", () => {
  const sim = renderableSimulation([burstsAt({ 0: "hitStars" }, 2)], "storybook");
  const particles = system(sim);
  sim.step(1);
  particles.update(sim.world, syncFrame(sim));
  const ring = particles.meshes.meshFor("star", "toon").ring;
  const style = sim.world.resource("style");
  const slot = style.paletteVector.indexOf("sunflower");
  const values = style.paletteVector.values;
  const expected = oklabToLinearSrgb(values[slot * 3], values[slot * 3 + 1], values[slot * 3 + 2], [
    0,
    0,
    0,
  ]);
  for (let channel = 0; channel < 3; channel++) {
    assertAlmostEquals(ring.read(0, "color", channel), expected[channel], 1e-6);
  }
  assertAlmostEquals(ring.read(0, "motion", 3), 2 * Math.PI, 1e-5, "1 revolution per second");
  particles.dispose();
});

Deno.test("TAE2012: emitParticles with an unknown preset throws with did-you-mean", () => {
  const sim = renderableSimulation();
  const error = assertThrows(() =>
    emitParticles(sim.world, "confeti" as never, { x: 0, y: 0, z: 0 })
  );
  assert(isToyArtError(error, "TAE2012"));
  assert(error.message.includes("confetti"));
});
