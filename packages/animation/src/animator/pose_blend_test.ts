/**
 * Pose rows (ANI-05, M04 §13.3 step 5): per layer the current state's points × crossfade, then the
 * fading-out state's points × (1 − crossfade), all × the layer weight, tagged with the layer index;
 * the rows the graph does not use keep weight 0, and the pose holds the same row objects every Tick.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals, assertStrictEquals } from "@std/assert";
import { ease } from "@toyart/core";
import type { AnimationGraphDocument } from "./animation_graph_document.ts";
import { setAnimatorParam } from "./animator_api.ts";
import { animatorSimulation, windupGraph } from "./animator_test_support.ts";

/** The wind-up graph plus an additive "wave" layer weighted by the param `wave`. */
function layeredGraph(): AnimationGraphDocument {
  const doc = windupGraph("animatorTestMover");
  return {
    ...doc,
    params: { ...doc.params, wave: { default: 0.5 } },
    layers: [doc.layers[0], {
      name: "wave",
      blend: "additive",
      weight: "wave",
      mask: ["head"],
      entry: "wave",
      states: { wave: { clip: "idle" } },
    }],
  };
}

Deno.test("rows: crossfade × blend weights × layer weight, layer tags, unused rows 0", () => {
  const { sim } = animatorSimulation({ graphs: [layeredGraph()] });
  const toy = sim.world.spawn({
    animator: { graph: "anim.windup-toy" },
    animatorTestMover: { velocity: { x: 3.5, y: 0, z: 0 } },
  });
  const pose = sim.world.get(toy.id)!.animatorPose!;
  const rowObjects = [...pose.poses];
  sim.step(4);
  const rows = () => pose.poses.map((row) => [row.clip, row.layer, row.weight] as const);
  assertEquals(rows().slice(0, 4).map(([clip, layer]) => [clip, layer]), [
    ["idle", 0],
    ["walk", 0],
    ["run", 0],
    ["idle", 1],
  ]);
  assertAlmostEquals(rows()[1][2], 0.5, 1e-12);
  assertAlmostEquals(rows()[3][2], 0.5, 1e-12, "additive layer weight from its param");
  assertEquals(rows().slice(4).every(([, , weight]) => weight === 0), true);

  sim.world.get(toy.id)!.animatorTestMover!.grounded = false;
  setAnimatorParam(sim.world, toy.id, "wave", 2);
  sim.step(3);
  // Third crossfade Tick: fade = easeInOutSine(2 / 6) for air, 1 − fade for the three blend rows.
  const fade = ease("easeInOutSine", 2 / 6);
  assertEquals(rows().slice(0, 5).map(([clip, layer]) => [clip, layer]), [
    ["jump-air", 0],
    ["idle", 0],
    ["walk", 0],
    ["run", 0],
    ["idle", 1],
  ]);
  assertAlmostEquals(rows()[0][2], fade, 1e-12);
  assertAlmostEquals(rows()[2][2] + rows()[3][2], 1 - fade, 1e-12);
  assertEquals(rows()[4][2], 1, "layer weight clamped to 1");
  for (let i = 0; i < 8; i++) assertStrictEquals(pose.poses[i], rowObjects[i], "rows reused");
});

Deno.test("the compiled seam lists per-layer masks and additive flags for render", () => {
  const { sim } = animatorSimulation({ graphs: [layeredGraph()] });
  const graph = sim.world.resource("animationGraphs").get("anim.windup-toy")!;
  assertEquals(graph.layerMasks, [null, ["head"]]);
  assertEquals(graph.layerAdditive, [false, true]);
  assertEquals(graph.morphNames, ["eyes-closed"]);
});
