/**
 * Stop-motion stepping (ANI-08, M04 §13.3 step 8, §13.7): the resolved rate (animator first, then
 * the Style Preset's `animation.steppingFps`), pose rows, morphs and `feelPose` changing only on
 * step Ticks, events on exactly the Ticks of the smooth clock, and `holdTransform` copied for
 * render.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Entity, Simulation } from "@toyart/core";
import { animatorSimulation } from "./animator_test_support.ts";
import { isStepTick, resolveStepFps } from "./stepping.ts";

Deno.test("resolveStepFps: animator first, else the style rounded; 1–3 become 4, above 30 is 30", () => {
  assertEquals(resolveStepFps(0, 0), 0);
  assertEquals(resolveStepFps(12, 0), 12);
  assertEquals(resolveStepFps(0, 7.6), 8);
  assertEquals(resolveStepFps(12, 8), 12);
  assertEquals(resolveStepFps(2, 0), 4);
  assertEquals(resolveStepFps(0, 1), 4);
  assertEquals(resolveStepFps(0, 45), 30);
});

Deno.test("step Ticks: ⌊tick · fps / tickRate⌋ changes (12 fps at 60 Hz: every 5th Tick)", () => {
  const steps = [];
  for (let tick = 0; tick < 21; tick++) if (isStepTick(tick, 12, 60)) steps.push(tick);
  assertEquals(steps, [0, 5, 10, 15, 20]);
  assertEquals(isStepTick(7, 0, 60), true, "smooth: every Tick");
});

/** Per Tick: the first row's time, the event Ticks and the feelPose y offset. */
function run(sim: Simulation, toy: Entity, ticks: number) {
  const reader = sim.world.events.reader("animationEvent");
  const rowTimes: number[] = [];
  const feelY: number[] = [];
  const eventTicks: number[] = [];
  for (let tick = 0; tick < ticks; tick++) {
    sim.step(1);
    const entity = sim.world.get(toy.id)!;
    rowTimes.push(entity.animatorPose!.poses[1].time);
    feelY.push(entity.feelPose!.position.y);
    if (reader.read().length > 0) eventTicks.push(tick);
  }
  reader.dispose();
  return { rowTimes, feelY, eventTicks, pose: sim.world.get(toy.id)!.animatorPose! };
}

function spawnWalker(sim: Simulation, steppingFps: number, holdTransform = false): Entity {
  return sim.world.spawn({
    transform: {},
    animator: { graph: "anim.windup-toy", steppingFps, holdTransform },
    animatorTestMover: { velocity: { x: 2, y: 0, z: 0 } },
    idleMotion: { bob: true },
  });
}

Deno.test("rows and feelPose change only on step Ticks; events keep the smooth clock's Ticks", () => {
  const smooth = animatorSimulation({ style: "diorama" }).sim;
  const stepped = animatorSimulation({ style: "diorama" }).sim;
  const a = run(smooth, spawnWalker(smooth, 0), 120);
  const b = run(stepped, spawnWalker(stepped, 12, true), 120);
  assertEquals(b.eventTicks, a.eventTicks, "stepping never moves events");
  assert(a.eventTicks.length >= 3);
  for (let tick = 1; tick < 120; tick++) {
    const step = tick % 5 === 0;
    assertEquals(b.rowTimes[tick] !== b.rowTimes[tick - 1], step, `rows at Tick ${tick}`);
    if (!step) assertEquals(b.feelY[tick], b.feelY[tick - 1], `feelPose held at Tick ${tick}`);
    if (step) assertEquals(b.rowTimes[tick], a.rowTimes[tick], "a step shows the live pose");
  }
  assert(a.feelY.some((y, i) => i > 0 && y !== a.feelY[i - 1]), "smooth feel moves");
  assertEquals(b.pose.stepFps, 12);
  assertEquals(b.pose.holdTransform, true);
  assertEquals(b.pose.steppedAtTick, 115);
  assertEquals(a.pose.stepFps, 0);
  assertEquals(a.pose.holdTransform, false);
});

Deno.test("animator.steppingFps 0 follows the Style Preset's animation.steppingFps", () => {
  const { sim } = animatorSimulation({
    style: { blend: { diorama: 1 }, overrides: { animation: { steppingFps: 8 } } },
  });
  const toy = spawnWalker(sim, 0);
  sim.step(2);
  assertEquals(sim.world.get(toy.id)!.animatorPose!.stepFps, 8);
  const shipped = animatorSimulation({ style: "storybook" }).sim;
  const plain = spawnWalker(shipped, 0);
  shipped.step(2);
  assertEquals(shipped.world.get(plain.id)!.animatorPose!.stepFps, 0, "both presets carry 0");
});
