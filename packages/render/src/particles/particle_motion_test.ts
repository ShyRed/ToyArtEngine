import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  easeOutBack,
  orbitOffset,
  PARTICLE_POP_IN_S,
  particleAlive,
  particleDisplacement,
  particleScale,
} from "./particle_motion.ts";
import { PARTICLE_PRESET_NAMES, PARTICLE_PRESETS } from "./particle_presets.ts";

/** 1 ms steps of dv/dt = a − k·v, integrated at the step midpoint (exact for constant a). */
function integrate(velocity: number, accel: number, drag: number, age: number): number {
  const step = 0.001;
  let position = 0;
  let v = velocity;
  for (let t = 0; t < age - 1e-12; t += step) {
    const dt = Math.min(step, age - t);
    const midVelocity = v + 0.5 * dt * (accel - drag * v);
    position += midVelocity * dt;
    v += dt * (accel - drag * midVelocity);
  }
  return position;
}

Deno.test("closed-form motion matches a 1 ms integration within 1 mm for every preset", () => {
  for (const name of PARTICLE_PRESET_NAMES) {
    const preset = PARTICLE_PRESETS[name];
    for (const speed of preset.speed) {
      for (let age = 0; age <= preset.lifeS + 1e-9; age += preset.lifeS / 10) {
        const vertical = particleDisplacement(speed, preset.accelY, preset.drag, age);
        const horizontal = particleDisplacement(speed, 0, preset.drag, age);
        assertAlmostEquals(vertical, integrate(speed, preset.accelY, preset.drag, age), 1e-3, name);
        assertAlmostEquals(horizontal, integrate(speed, 0, preset.drag, age), 1e-3, name);
      }
    }
  }
});

Deno.test("drag → 0 approaches the ballistic formula continuously", () => {
  const ballistic = particleDisplacement(4, -6, 0, 0.8);
  assertAlmostEquals(ballistic, 4 * 0.8 - 0.5 * 6 * 0.64, 1e-12);
  for (const drag of [1e-2, 5e-3, 2e-3]) {
    assertAlmostEquals(particleDisplacement(4, -6, drag, 0.8), ballistic, 20 * drag);
  }
  // Just above the switch the drag formula is still accurate (no catastrophic cancellation in f64).
  assertAlmostEquals(particleDisplacement(4, -6, 1.001e-3, 0.8), ballistic, 0.01);
});

Deno.test("scale: pop-in with overshoot, shrink over the last quarter, 0 when dead", () => {
  assertEquals(particleScale(0.2, 0.2, 0.5, -0.01), 0);
  assertAlmostEquals(particleScale(0.2, 0.2, 0.5, 0), 0, 1e-12);
  assertAlmostEquals(particleScale(0.2, 0.2, 0.5, PARTICLE_POP_IN_S), 0.2, 1e-12);
  assert(particleScale(0.2, 0.2, 0.5, 0.06) > 0.2, "overshoots before settling");
  assertAlmostEquals(particleScale(0.2, 0.2, 0.5, 0.3), 0.2, 1e-12);
  assertAlmostEquals(particleScale(0.2, 0.2, 0.5, 0.5), 0, 1e-12);
  assertEquals(particleScale(0.2, 0.2, 0.5, 0.51), 0);
  // jumpRing: 0.3 -> 1.0 over its life (before the fade-out)
  assertAlmostEquals(particleScale(0.3, 1.0, 0.25, 0.125), 0.65, 1e-9);
  assertAlmostEquals(easeOutBack(0), 0, 1e-12);
  assertAlmostEquals(easeOutBack(1), 1, 1e-12);
});

Deno.test("orbit: a horizontal circle at ω, phase from the seed; alive window", () => {
  const out = { x: 0, y: 0, z: 0 };
  orbitOffset(0.35, 2 * Math.PI, 0, 0.25, out);
  assertAlmostEquals(out.x, 0, 1e-12);
  assertAlmostEquals(out.z, 0.35, 1e-12);
  assertEquals(out.y, 0);
  orbitOffset(0.35, 2 * Math.PI, 0.5, 0, out);
  assertAlmostEquals(out.x, -0.35, 1e-12);
  assert(particleAlive(1, 0.5, 1.5));
  assert(!particleAlive(1, 0.5, 1.51));
  assert(!particleAlive(1, 0.5, 0.99));
});
