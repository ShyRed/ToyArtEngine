import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import {
  bobLiftM,
  breathScaleXZ,
  breathScaleY,
  IDLE_PICK,
  idlePhase,
  pickInRange,
  pulseScale,
  spinAngleDeg,
  swayRollDeg,
} from "./idle_curve.ts";

const EPS = 1e-9;
const DT = 1 / 60;
const diorama = dioramaPreset.animation.idle;
const storybook = storybookPreset.animation.idle;

Deno.test("the phase hash is stable per Entity id, spread over [0, 1), and an explicit phase wins", () => {
  assertEquals(idlePhase(-1, 7), idlePhase(-1, 7));
  assertNotEquals(idlePhase(-1, 7), idlePhase(-1, 8));
  const phases = new Set<number>();
  for (let id = 0; id < 100; id++) {
    const phase = idlePhase(-1, id);
    assert(phase >= 0 && phase < 1);
    phases.add(Math.floor(phase * 10));
  }
  assert(phases.size >= 8, "hashes spread over most tenths");
  assertEquals(idlePhase(0.25, 7), 0.25);
  assertEquals(idlePhase(1.25, 7), 0.25);
});

Deno.test("amplitudes and periods are picked inside the profile ranges (swayPeriodS included)", () => {
  for (let id = 0; id < 200; id++) {
    const phase = idlePhase(-1, id);
    const breath = pickInRange(diorama.breathPeriodS, phase, IDLE_PICK.breathPeriod);
    assert(breath >= 2.5 && breath <= 4, `breath period ${breath}`);
    const sway = pickInRange(diorama.swayPeriodS, phase, IDLE_PICK.swayPeriod);
    assert(sway >= 3 && sway <= 5, `sway period ${sway}`);
    const swayDeg = pickInRange(diorama.swayDeg, phase, IDLE_PICK.swayAmplitude);
    assert(swayDeg >= 2 && swayDeg <= 5);
    const bob = pickInRange(diorama.bobM, phase, IDLE_PICK.bobAmplitude);
    assert(bob >= 0.03 && bob <= 0.08);
    const bobPeriod = pickInRange(diorama.bobPeriodS, phase, IDLE_PICK.bobPeriod);
    assert(bobPeriod >= 1.2 && bobPeriod <= 2.5);
  }
  // Storybook's sway period is fixed at 2 bars of 110 bpm.
  assertAlmostEquals(pickInRange(storybook.swayPeriodS, 0.3, IDLE_PICK.swayPeriod), 4.36, EPS);
  // The same phase always picks the same value.
  assertEquals(
    pickInRange(diorama.swayDeg, 0.42, IDLE_PICK.swayAmplitude),
    pickInRange(diorama.swayDeg, 0.42, IDLE_PICK.swayAmplitude),
  );
});

Deno.test("breath, sway and bob follow sin with their amplitude; motionScale halves them", () => {
  // Quarter period: sin = 1.
  assertAlmostEquals(breathScaleY(0.03, 1, 3, 0.75, 0), 1.03, EPS);
  assertAlmostEquals(breathScaleXZ(0.03, 1, 3, 0.75, 0), 0.985, EPS);
  assertAlmostEquals(breathScaleY(0.03, 0.5, 3, 0.75, 0), 1.015, EPS);
  assertAlmostEquals(swayRollDeg(4, 1, 4, 1, 0), 4, EPS);
  assertAlmostEquals(swayRollDeg(4, 0.5, 4, 1, 0), 2, EPS);
  assertAlmostEquals(bobLiftM(0.05, 1, 2, 0.5, 0), 0.05, EPS);
  assertAlmostEquals(bobLiftM(0.05, 0.5, 2, 0.5, 0), 0.025, EPS);
});

Deno.test("spin is linear at 225 deg/s (one turn per 1.6 s); motionScale 0.5 halves it", () => {
  let angle = 0;
  for (let tick = 0; tick < 60; tick++) {
    angle = spinAngleDeg(angle, diorama.spinDegPerS, 1, DT);
    // Linear: every Tick adds the same step.
    if (tick === 29) assertAlmostEquals(angle, 112.5, 1e-6);
  }
  assertAlmostEquals(angle, 225, 1e-6);
  let full = 0;
  for (let tick = 0; tick < 96; tick++) full = spinAngleDeg(full, 225, 1, DT);
  assert(full < 1e-6 || full > 360 - 1e-6, `1.6 s is one revolution, got ${full}`);
  let reduced = 0;
  for (let tick = 0; tick < 60; tick++) reduced = spinAngleDeg(reduced, 225, 0.5, DT);
  assertAlmostEquals(reduced, 112.5, 1e-6);
});

Deno.test("hazard pulse is ±4 % at 1.5 Hz; motionScale 0.5 halves it", () => {
  const { pulseAmount, pulseHz } = storybook;
  let max = -Infinity;
  let min = Infinity;
  for (let i = 0; i <= 600; i++) {
    const s = pulseScale(pulseAmount, 1, pulseHz, i / 600, 0);
    max = Math.max(max, s);
    min = Math.min(min, s);
  }
  assertAlmostEquals(max, 1.04, 1e-4);
  assertAlmostEquals(min, 0.96, 1e-4);
  // Period 1 / 1.5 s.
  assertAlmostEquals(pulseScale(pulseAmount, 1, pulseHz, 1 / 6, 0), 1.04, EPS);
  assertAlmostEquals(pulseScale(pulseAmount, 1, pulseHz, 1 / 6 + 1 / 1.5, 0), 1.04, EPS);
  assertAlmostEquals(pulseScale(pulseAmount, 0.5, pulseHz, 1 / 6, 0), 1.02, EPS);
});
