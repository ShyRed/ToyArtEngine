/**
 * Code-driven params (M04 §13.4): setAnimatorParam (TAE5008 for an undeclared name, booleans as
 * 0/1, sourced params overwritten next Tick), fireAnimatorTrigger (1 until a transition consumes
 * it) and resetAnimator (entry states, phases 0, no fades, params from animator.params).
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import type { AnimationGraphDocument } from "./animation_graph_document.ts";
import { fireAnimatorTrigger, resetAnimator, setAnimatorParam } from "./animator_api.ts";
import { animatorSimulation, windupGraph } from "./animator_test_support.ts";

/** The wind-up graph plus a code-driven `aim` number and a `bonked` trigger into `hurt`. */
function bonkGraph(): AnimationGraphDocument {
  const doc = windupGraph("animatorTestMover");
  return {
    ...doc,
    params: { ...doc.params, aim: { default: 0 }, bonked: { kind: "trigger" } },
    layers: [{
      ...doc.layers[0],
      states: { ...doc.layers[0].states, hurt: { clip: "land", loop: false } },
      transitions: [
        { from: "*", to: "hurt", when: [["bonked", "==", true]], fadeS: 0.05 },
        ...doc.layers[0].transitions!,
        { from: "hurt", to: "locomotion", atEnd: true },
      ],
    }],
  };
}

function setup() {
  const { sim } = animatorSimulation({ graphs: [bonkGraph()] });
  const toy = sim.world.spawn({
    animator: { graph: "anim.windup-toy", params: { aim: 0.25 } },
    animatorTestMover: { velocity: { x: 1, y: 0, z: 0 } },
  });
  const pose = () => sim.world.get(toy.id)!.animatorPose!;
  return { sim, toy, pose };
}

Deno.test("setAnimatorParam writes numbers and booleans; TAE5008 names the graph and candidates", () => {
  const { sim, toy, pose } = setup();
  setAnimatorParam(sim.world, toy.id, "aim", 0.75);
  assertEquals(pose().params.aim, 0.75);
  setAnimatorParam(sim.world, toy.id, "grounded", false);
  assertEquals(pose().params.grounded, 0);
  sim.step(1);
  assertEquals(pose().params.aim, 0.75, "code-driven params keep their value");
  assertEquals(pose().params.grounded, 1, "sourced params are rewritten every Tick");
  const error = assertThrows(() => setAnimatorParam(sim.world, toy.id, "aimm", 1));
  assert(isToyArtError(error, "TAE5008"));
  assert(error.message.includes('"aim"'), "did-you-mean");
  const plain = sim.world.spawn({ transform: {} });
  setAnimatorParam(sim.world, plain.id, "aim", 1); // no animator: nothing to do
  assertEquals(sim.world.get(plain.id)!.animatorPose, undefined);
});

Deno.test("fireAnimatorTrigger: 1 until the transition that uses it consumes it", () => {
  const { sim, toy, pose } = setup();
  sim.step(3);
  fireAnimatorTrigger(sim.world, toy.id, "bonked");
  assertEquals(pose().params.bonked, 1);
  sim.step(1);
  assertEquals(pose().layers[0].state, "hurt");
  assertEquals(pose().params.bonked, 0);
});

Deno.test("resetAnimator: entry states, phase 0, no fade, params from animator.params", () => {
  const { sim, toy, pose } = setup();
  setAnimatorParam(sim.world, toy.id, "aim", 0.9);
  sim.world.get(toy.id)!.animatorTestMover!.grounded = false;
  sim.step(3);
  assertEquals(pose().layers[0].state, "air");
  resetAnimator(sim.world, toy.id);
  const layer = pose().layers[0];
  assertEquals([layer.state, layer.phase, layer.stateTicks, layer.previous, layer.fadeTicks], [
    "locomotion",
    0,
    0,
    "",
    0,
  ]);
  assertEquals(pose().params.aim, 0.25);
  assertEquals(pose().poses.every((row) => row.weight === 0), true);
});
