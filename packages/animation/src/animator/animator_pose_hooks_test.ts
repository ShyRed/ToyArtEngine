/**
 * `animatorPose` lifecycle (ANI-04, M04 §13.1): added and pre-sized with `animator`, removed with
 * it, values given at spawn kept (a World dump round trip), and its serialization flags (never
 * authored, never saved; `animator` is purely authored).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { definePlugin, defineSystem } from "@toyart/core";
import { Animator } from "./animator_component.ts";
import { AnimatorPose } from "./animator_pose_component.ts";
import { animatorSimulation } from "./animator_test_support.ts";

Deno.test("animatorPose is added with animator (pre-sized) and removed with it", () => {
  const { sim } = animatorSimulation();
  const world = sim.world;
  const toy = world.spawn({ animator: { graph: "anim.windup-toy" } });
  assert(world.has(toy, "animatorPose"), "added at once outside phases");
  const pose = world.get(toy.id)!.animatorPose!;
  assertEquals(pose.layers.length, 4);
  assertEquals(pose.poses.length, 8);
  assertEquals(Object.keys(pose.params), ["speed", "grounded"], "one key per graph param");
  assertEquals(Object.keys(pose.morphs), ["eyes-closed"], "one key per procedural morph");
  world.remove(toy, "animator");
  assert(!world.has(toy, "animatorPose"));
  const plain = world.spawn({ transform: {} });
  assert(!world.has(plain, "animatorPose"));
});

Deno.test("added inside a phase: the pose arrives at the flush and binds in the same Tick", () => {
  const addAnimator = definePlugin({
    name: "addAnimator",
    systems: {
      add: defineSystem({
        phase: "tick",
        queries: { plain: { with: ["transform"], without: ["animator"] } },
        run(world, ctx) {
          for (const entity of ctx.queries.plain.entities) {
            world.add(entity, "animator", { graph: "anim.windup-toy" });
          }
        },
      }),
    },
  });
  const { sim } = animatorSimulation({ plugins: [addAnimator] });
  const world = sim.world;
  const toy = world.spawn({ transform: {} });
  sim.step(1);
  const pose = world.get(toy.id)!.animatorPose!;
  assertEquals(pose.layers[0].state, "locomotion");
});

Deno.test("spawn data with animatorPose keeps its values (dump round trip)", () => {
  const { sim } = animatorSimulation();
  const toy = sim.world.spawn({
    animator: { graph: "anim.windup-toy", params: { speed: 9 } },
    animatorPose: {
      params: { speed: 1.5, grounded: 0 },
      layers: [{
        state: "air",
        phase: 0.25,
        stateTicks: 7,
        previous: "",
        previousPhase: 0,
        fadeTicks: 0,
        fadeElapsed: 0,
      }],
      blinkStartTick: 40,
      blinkEndTick: 46,
    },
  });
  const pose = sim.world.get(toy.id)!.animatorPose!;
  assertEquals(pose.layers[0].state, "air");
  assertEquals(pose.layers[0].phase, 0.25);
  assertEquals(pose.layers[0].stateTicks, 7);
  assertEquals(
    { ...pose.params },
    { speed: 1.5, grounded: 0 },
    "pose values win over animator.params",
  );
  assertEquals([pose.blinkStartTick, pose.blinkEndTick], [40, 46]);
});

Deno.test("unsourced params start at animator.params, else the graph default", () => {
  const { sim } = animatorSimulation({
    graphs: [{
      type: "animationGraph",
      formatVersion: 1,
      id: "anim.windup-toy",
      model: "mesh.char-windup-toy",
      params: { aim: { default: 0.5 }, armed: { kind: "boolean" }, poke: { kind: "trigger" } },
      layers: [{ name: "base", entry: "idle", states: { idle: { clip: "idle" } } }],
    }],
  });
  const toy = sim.world.spawn({ animator: { graph: "anim.windup-toy", params: { armed: 1 } } });
  assertEquals({ ...sim.world.get(toy.id)!.animatorPose!.params }, { aim: 0.5, armed: 1, poke: 0 });
});

Deno.test("flags: animator is authored visual data; animatorPose is never authored or saved", () => {
  assertEquals([Animator.visual, Animator.authored, Animator.persist], [true, true, true]);
  assertEquals([AnimatorPose.visual, AnimatorPose.authored, AnimatorPose.persist], [
    true,
    false,
    false,
  ]);
});
