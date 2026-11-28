import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import {
  hopContactScaleY,
  hopLiftM,
  locomotionAmplitude,
  rollAngleDeg,
  stepPhaseDelta,
  waddleRollDeg,
  wrap,
} from "./locomotion_curve.ts";

const EPS = 1e-9;
const DT = 1 / 60;
const diorama = dioramaPreset.animation;
const storybook = storybookPreset.animation;

/** Steps per second at a constant speed (60 Ticks). */
function stepsPerSecond(stepHz: number, speed: number, fullSpeed: number): number {
  let phase = 0;
  for (let tick = 0; tick < 60; tick++) phase += stepPhaseDelta(stepHz, speed, fullSpeed, DT);
  return phase;
}

Deno.test("hop height is hopHeight x exaggeration (Diorama 3 cm, Storybook 5 cm) at the top", () => {
  const dioramaHeight = diorama.locomotion.hopHeight * diorama.exaggeration;
  assertAlmostEquals(hopLiftM(dioramaHeight, 0.5, 1), 0.03, EPS);
  assertAlmostEquals(
    hopLiftM(storybook.locomotion.hopHeight * storybook.exaggeration, 0.5, 1),
    0.05,
    EPS,
  );
  assertEquals(hopLiftM(0.05, 0, 1), 0);
  assertAlmostEquals(hopLiftM(0.05, 0.5, 0.5), 0.025, EPS);
  // Contact squash 0.95 at the foot contact, none at the top.
  assertAlmostEquals(hopContactScaleY(1, 1, 0, 1), 0.95, EPS);
  assertAlmostEquals(hopContactScaleY(1, 1, 0.5, 1), 1, EPS);
  assertAlmostEquals(hopContactScaleY(0.6, 1, 0, 1), 0.97, EPS);
});

Deno.test("step rate reaches stepHz at fullSpeed and never goes above (Storybook 7 Hz at 7 m/s)", () => {
  const loco = storybook.locomotion;
  assertAlmostEquals(stepsPerSecond(loco.stepHz, 7, loco.fullSpeed), 7, 1e-9);
  assertAlmostEquals(stepsPerSecond(loco.stepHz, 12, loco.fullSpeed), 7, 1e-9);
  assertAlmostEquals(stepsPerSecond(loco.stepHz, 3.5, loco.fullSpeed), 3.5, 1e-9);
  const dio = diorama.locomotion;
  assertAlmostEquals(stepsPerSecond(dio.stepHz, dio.fullSpeed, dio.fullSpeed), 5, 1e-9);
});

Deno.test("waddle rolls waddleDeg x E at the quarter step", () => {
  const waddle = diorama.locomotion.waddleDeg * diorama.exaggeration;
  assertAlmostEquals(waddleRollDeg(waddle, 0.25, 1), 3.6, EPS);
  assertAlmostEquals(waddleRollDeg(waddle, 0.75, 1), -3.6, EPS);
});

Deno.test("roll turns distance / radius (rollDegPerMeter overrides when > 0)", () => {
  assertAlmostEquals(rollAngleDeg(1, 0.5, 0), 2 * 180 / Math.PI, EPS);
  assertAlmostEquals(rollAngleDeg(Math.PI * 0.5, 0.5, 0), 180, EPS);
  assertEquals(rollAngleDeg(2, 0.5, 90), 180);
  assertAlmostEquals(rollAngleDeg(-1, 0.5, 0), -2 * 180 / Math.PI, EPS);
  assertEquals(wrap(370, 360), 10);
  assertEquals(wrap(-10, 360), 350);
});

Deno.test("locomotion fades out below 0.1 m/s and is full from 0.4 m/s", () => {
  assertEquals(locomotionAmplitude(0), 0);
  assertEquals(locomotionAmplitude(0.1), 0);
  assert(locomotionAmplitude(0.25) > 0 && locomotionAmplitude(0.25) < 1);
  assertEquals(locomotionAmplitude(0.4), 1);
  assertEquals(locomotionAmplitude(7), 1);
  assertEquals(hopLiftM(0.05, 0.5, locomotionAmplitude(0.05)), 0);
});
