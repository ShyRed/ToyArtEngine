/**
 * Animation Graph compilation (ANI-05, M04 §13.2): names become indices, durations come from the
 * mesh meta, and every problem (TAE5007 clips, TAE5008 params, TAE5012 mask bones, the blink morph,
 * sources, blend points, the row budget) is reported at once as one TAE5009.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { createSimulation, isToyArtError, type RegistryView } from "@toyart/core";
import type { AnimationGraphDocument } from "./animation_graph_document.ts";
import { animatorTestComponents, WINDUP_MESH_META, windupGraph } from "./animator_test_support.ts";
import { compileAnimationGraph } from "./compile_graph.ts";
import { PARAM_BOOLEAN, PARAM_NUMBER, STATE_BLEND1D, STATE_CLIP } from "./compiled_graph.ts";

function registry(): RegistryView {
  return createSimulation({ plugins: [animatorTestComponents] }).world.registry;
}

/** The TAE5009 problems of compiling `doc`. */
function problemsOf(doc: AnimationGraphDocument): readonly { path: string; message: string }[] {
  const error = assertThrows(() => compileAnimationGraph(doc, WINDUP_MESH_META, registry()));
  assert(isToyArtError(error, "TAE5009"), String(error));
  return error.problems;
}

Deno.test("the wind-up graph compiles: clip table, durations, params, states, events, blink", () => {
  const graph = compileAnimationGraph(windupGraph(), WINDUP_MESH_META, registry());
  assertEquals(graph.id, "anim.windup-toy");
  assertEquals(graph.clipNames, ["idle", "walk", "run", "jump-air", "fall", "land"]);
  assertEquals([...graph.clipDurations], [2, 1, 0.6, 0.6, 0.8, 0.3]);
  assertEquals(graph.morphNames, ["eyes-closed"]);
  assertEquals(graph.layerMasks, [null]);
  assertEquals(graph.layerAdditive, [false]);
  assertEquals(graph.paramNames, ["speed", "grounded"]);
  assertEquals(graph.params.map((param) => param.kind), [PARAM_NUMBER, PARAM_BOOLEAN]);
  assertEquals(graph.params[1].defaultValue, 1);
  assert(graph.params.every((param) => param.source !== null), "sources compiled");
  const layer = graph.layers[0];
  assertEquals(layer.states.map((state) => state.kind), [
    STATE_BLEND1D,
    STATE_CLIP,
    STATE_CLIP,
    STATE_CLIP,
  ]);
  assertEquals([...layer.states[0].nativeSpeeds], [0, 2, 5]);
  assertEquals(layer.states[3].loop, false);
  assertEquals(layer.transitions.map((t) => [t.from, t.to]), [[0, 1], [1, 3], [1, 2], [2, 3], [
    3,
    0,
  ]]);
  assertEquals(layer.transitions[0].fadeS, 0.1);
  assertEquals(graph.events[1]?.names, ["footstep", "footstep"]);
  assertEquals([...graph.events[1]!.times], [0.25, 0.75]);
  assertEquals(graph.events[0], null);
  assertEquals(graph.blink, {
    morph: "eyes-closed",
    morphSlot: 0,
    intervalMinS: 2,
    intervalMaxS: 6,
    closedS: 0.12,
  });
});

Deno.test("every mesh and param problem is reported at once as TAE5009", () => {
  const doc = windupGraph();
  const broken: AnimationGraphDocument = {
    ...doc,
    params: { ...doc.params, aim: { kind: "boolean" } },
    layers: [{
      ...doc.layers[0],
      mask: ["hips", "tail"],
      weight: "aim",
      states: {
        ...doc.layers[0].states,
        air: { clip: "jump-ar" },
        locomotion: {
          blend1d: { param: "sped", points: [{ clip: "idle", at: 2 }, { clip: "walk", at: 1 }] },
        },
      },
    }],
    blink: { morph: "eyes-closd", intervalS: [2, 6], closedS: 0.12 },
  };
  const problems = problemsOf(broken);
  const text = problems.map((problem) => `${problem.path}: ${problem.message}`).join("\n");
  assert(text.includes('TAE5007: Graph "anim.windup-toy" uses clip "jump-ar"'), text);
  assert(text.includes('"jump-air"'), "did-you-mean for the clip");
  assert(text.includes('TAE5008: Param "sped" is not declared'), text);
  assert(text.includes('TAE5012: Layer "base" of graph "anim.windup-toy" masks bone "tail"'), text);
  assert(text.includes('param "aim" must be a number param'), text);
  assert(text.includes("sorted by `at`"), text);
  assert(text.includes('no morph target "eyes-closd"'), text);
  assert(text.includes('"eyes-closed"'), "did-you-mean for the morph");
});

Deno.test("sources must name registered Component values; measure only on vec3", () => {
  const doc = windupGraph();
  const problems = problemsOf({
    ...doc,
    params: {
      speed: { source: "animatorTestMover.velocity" },
      grounded: { kind: "boolean", source: "animatorTestMover.mode" },
      lean: { source: "animatorTestMover.lean", measure: "x" },
      gone: { source: "noSuchComponent.value" },
    },
  });
  const text = problems.map((problem) => problem.message).join("\n");
  assert(text.includes("a vec3 field needs a measure"), text);
  assert(text.includes('an enum field is read by a boolean param with "equals"'), text);
  assert(text.includes('measure "x" applies to vec3 fields only'), text);
  assert(text.includes('no Component named "noSuchComponent"'), text);
});

Deno.test("structural problems (unknown keys, bad states) fail before mesh checks", () => {
  const doc = windupGraph();
  const problems = problemsOf({
    ...doc,
    layers: [{
      ...doc.layers[0],
      entry: "nowhere",
      states: {
        ...doc.layers[0].states,
        odd: { clip: "idle", blend1d: { param: "speed", points: [] } },
      },
      extra: true,
    } as never],
  });
  const paths = problems.map((problem) => problem.path);
  assert(paths.includes("layers[0].extra"), paths.join());
  assert(paths.includes("layers[0].entry"), paths.join());
  assert(paths.includes("layers[0].states.odd"), paths.join());
});

Deno.test("trigger conditions are written [name, '==', true]; booleans compare with booleans", () => {
  const doc = windupGraph();
  const problems = problemsOf({
    ...doc,
    params: { ...doc.params, bonked: { kind: "trigger" } },
    layers: [{
      ...doc.layers[0],
      transitions: [
        { from: "*", to: "land", when: [["bonked", "==", false]] },
        { from: "air", to: "land", when: [["grounded", "==", 1]] },
      ],
    }],
  });
  const text = problems.map((problem) => problem.message).join("\n");
  assert(text.includes('trigger "bonked" is written [name, "==", true]'), text);
  assert(text.includes('param "grounded" is a boolean; compare it with a boolean'), text);
});

Deno.test("2D blends: equal points are rejected; the row budget is 8 rows across layers", () => {
  const doc = windupGraph();
  const five = [[0, 0], [0, 2], [2, 0], [-2, 0], [0, -2]].map(([x, y], i) => ({
    clip: ["idle", "walk", "run", "fall", "land"][i],
    at: [x, y] as [number, number],
  }));
  const problems = problemsOf({
    ...doc,
    params: { ...doc.params, x: {}, y: {} },
    layers: [doc.layers[0], {
      name: "upper",
      entry: "aim",
      states: {
        aim: { blend2d: { x: "x", y: "y", points: [...five, { clip: "walk", at: [0, 2] }] } },
      },
    }],
  });
  const text = problems.map((problem) => problem.message).join("\n");
  assert(text.includes("2D blend point equals point 1"), text);
  assert(text.includes("needs up to 10 pose rows"), text);
});
