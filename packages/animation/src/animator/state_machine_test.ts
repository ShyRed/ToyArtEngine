/**
 * One layer's state machine (ANI-05, M04 §13.3 steps 2–4): transition order and conditions, atEnd
 * for looping and non-looping states, "*" sources, triggers consumed by the transition that uses
 * them, easeInOutSine crossfades that a new transition replaces, and phase sync with `nativeSpeed`
 * rates.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation, ease } from "@toyart/core";
import type { AnimationGraphDocument } from "./animation_graph_document.ts";
import { animatorTestComponents, WINDUP_MESH_META, windupGraph } from "./animator_test_support.ts";
import { compileAnimationGraph } from "./compile_graph.ts";
import type { CompiledAnimationGraph } from "./compiled_graph.ts";
import type { LayerStateData } from "./pose_values.ts";
import { enterLayer, LayerStep, stepLayer } from "./state_machine.ts";

const registry = createSimulation({ plugins: [animatorTestComponents] }).world.registry;

/** A compiled graph, a fresh layer state at entry and its params (speed 0, grounded). */
function setup(doc: AnimationGraphDocument = windupGraph("animatorTestMover")) {
  const graph: CompiledAnimationGraph = compileAnimationGraph(doc, WINDUP_MESH_META, registry);
  const layer = graph.layers[0];
  const value: LayerStateData = {
    state: "",
    phase: 0,
    stateTicks: 0,
    previous: "",
    previousPhase: 0,
    fadeTicks: 0,
    fadeElapsed: 0,
  };
  enterLayer(layer, value);
  const params = Float64Array.from(graph.params, (param) => param.defaultValue);
  const step = new LayerStep();
  const cycled = new Uint8Array(4);
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) stepLayer(layer, value, params, step, cycled, 0);
  };
  return { graph, layer, value, params, step, tick };
}

Deno.test("locomotion -> air on grounded false: previous, fade Ticks, phase restart", () => {
  const { value, params, step, tick } = setup();
  tick(10);
  assertEquals(value.state, "locomotion");
  const phaseBefore = value.phase;
  params[1] = 0;
  tick();
  assert(step.fired);
  assertEquals(value.state, "air");
  assertEquals(value.previous, "locomotion");
  assertEquals(value.fadeTicks, 6, "round(0.1 s · 60)");
  assertEquals(value.fadeElapsed, 1);
  assertEquals(value.stateTicks, 1);
  assertAlmostEquals(value.phase, 1 / 60 / 0.6, 1e-12, "advanced from 0 in the firing Tick");
  assert(value.previousPhase > phaseBefore, "the fading-out state keeps advancing");
  assertEquals(step.fade, 0, "first crossfade Tick: easeInOutSine(0)");
});

Deno.test("crossfade weight is easeInOutSine(fadeElapsed / fadeTicks) and ends after fadeTicks", () => {
  const { value, params, step, tick } = setup();
  params[1] = 0;
  const fades: number[] = [];
  for (let i = 0; i < 6; i++) {
    tick();
    fades.push(step.fade);
    assert(step.previous !== null, `fading out on Tick ${i}`);
  }
  for (let i = 0; i < 6; i++) assertAlmostEquals(fades[i], ease("easeInOutSine", i / 6), 1e-12);
  assertEquals(value.previous, "", "cleared at the end");
  assertEquals(value.fadeTicks, 0);
  tick();
  assertEquals(step.fade, 1);
  assertEquals(step.previous, null);
});

Deno.test("a transition during a crossfade replaces the fading-out state", () => {
  const { value, params, tick } = setup();
  params[1] = 0;
  tick(2);
  assertEquals(value.previous, "locomotion");
  params[1] = 1;
  tick();
  assertEquals(value.state, "land");
  assertEquals(value.previous, "air", "no third state");
  assertEquals(value.fadeTicks, 3, "round(0.05 s · 60)");
});

Deno.test("atEnd: non-looping land ends at phase 1, looping air after one full cycle", () => {
  const { value, params, tick } = setup();
  params[1] = 0;
  tick();
  assertEquals(value.state, "air");
  let airTicks = 1;
  while (value.state === "air" && airTicks < 100) {
    tick();
    airTicks++;
  }
  assertEquals(value.state, "fall");
  // A 0.6 s cycle is 36 Ticks; the transition fires on the Tick after the wrap (float sums of
  // 1/36 may land the wrap on Tick 36 or 37).
  assert(airTicks === 37 || airTicks === 38, `air lasted ${airTicks} Ticks`);
  params[1] = 1;
  tick();
  assertEquals(value.state, "land");
  tick(17);
  assertEquals(value.state, "land");
  assertEquals(value.phase, 1, "non-looping clamps at 1 (0.3 s = 18 Ticks)");
  tick();
  assertEquals(value.state, "locomotion");
});

Deno.test("'*' matches every state but the target; triggers reset when consumed", () => {
  const doc = windupGraph("animatorTestMover");
  const { value, params, graph, tick } = setup({
    ...doc,
    params: { ...doc.params, bonked: { kind: "trigger" } },
    layers: [{
      ...doc.layers[0],
      states: { ...doc.layers[0].states, hurt: { clip: "land", loop: false } },
      transitions: [
        { from: "*", to: "hurt", when: [["bonked", "==", true]], fadeS: 0 },
        ...doc.layers[0].transitions!,
        { from: "hurt", to: "locomotion", atEnd: true },
      ],
    }],
  });
  const bonked = graph.paramIndex.get("bonked")!;
  params[bonked] = 1;
  tick();
  assertEquals(value.state, "hurt");
  assertEquals(params[bonked], 0, "consumed");
  assertEquals(value.previous, "", "fadeS 0: no crossfade");
  params[bonked] = 1;
  tick();
  assertEquals(value.state, "hurt", "'*' never re-enters its own target");
  assertEquals(params[bonked], 1, "not consumed while no transition fired");
});

Deno.test("phase sync: Σ wᵢ·rᵢ/durationᵢ with nativeSpeed rates; rows share one phase", () => {
  const { value, params, step, tick } = setup();
  params[0] = 3.5;
  tick();
  assertEquals([...step.currentWeights.subarray(0, 3)], [0, 0.5, 0.5]);
  const advance = 0.5 * 1.6 / 1 + 0.5 * (3.5 / 5) / 0.6;
  assertAlmostEquals(value.phase, advance / 60, 1e-12);
  assertEquals(step.dominantPoint, 1, "ties go to the earlier point (walk)");
  params[0] = 0;
  const before = value.phase;
  tick();
  assertAlmostEquals(value.phase - before, 1 / 2 / 60, 1e-12, "idle alone: rate 1, 2 s clip");
});

Deno.test("layer weight from a number param is clamped to 0..1", () => {
  const doc = windupGraph("animatorTestMover");
  const { params, step, graph, tick } = setup({
    ...doc,
    params: { ...doc.params, blend: { default: 1.5 } },
    layers: [{ ...doc.layers[0], weight: "blend" }],
  });
  tick();
  assertEquals(step.layerWeight, 1);
  params[graph.paramIndex.get("blend")!] = 0.25;
  tick();
  assertEquals(step.layerWeight, 0.25);
});
