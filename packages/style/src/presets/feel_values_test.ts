import { assertEquals } from "@std/assert";
import { dioramaPreset } from "./diorama.ts";
import { storybookPreset } from "./storybook.ts";

Deno.test("Animation Feel Profile values of §10.1, Diorama column", () => {
  const a = dioramaPreset.animation;
  assertEquals([a.exaggeration, a.squashClamp, a.motionScale], [0.6, [0.8, 1.2], 1]);
  assertEquals(a.squash.land, {
    amount: 0.7,
    overshoot: 1.08,
    squashS: 0.05,
    overshootS: 0.09,
    settleS: 0.09,
    minSpeed: 1,
    fullSpeed: 8,
  });
  assertEquals(a.squash.impact, { amount: 0.8, squashS: 0.04, jitters: 3, jitterS: 0.2 });
  assertEquals(a.lean, { runDeg: 10, skidDeg: 15, spring: "snappy" });
  assertEquals(a.locomotion, {
    hopHeight: 0.05,
    stepHz: 5,
    fullSpeed: 6,
    waddleDeg: 6,
    rollDegPerMeter: 0,
  });
  assertEquals(a.idle.swayPeriodS, [3, 5]);
  assertEquals([a.idle.spinDegPerS, a.idle.pulseAmount, a.idle.pulseHz], [225, 0.04, 1.5]);
  assertEquals(a.cutout.flutterHz, 6);
});

Deno.test("Animation Feel Profile values of §10.1, Storybook column", () => {
  const a = storybookPreset.animation;
  assertEquals([a.exaggeration, a.squashClamp], [1, [0.6, 1.4]]);
  assertEquals(a.squash.impact, { amount: 0.7, squashS: 0.04, jitters: 3, jitterS: 0.24 });
  assertEquals(a.squash.jump, dioramaPreset.animation.squash.jump);
  assertEquals([a.locomotion.stepHz, a.locomotion.fullSpeed], [7, 7]);
  assertEquals(a.idle.breathPeriodS, [3, 3]);
  assertEquals(a.idle.swayDeg, [3, 6]);
  assertEquals(a.idle.swayPeriodS, [4.36, 4.36]);
  assertEquals(a.springs, dioramaPreset.animation.springs);
});
