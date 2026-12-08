import { assert, assertEquals } from "@std/assert";
import type { EntityId, Simulation } from "@toyart/core";
import { fireAnimatorTrigger, setAnimatorParam } from "../animator/animator_api.ts";
import { animatorSimulation } from "../animator/animator_test_support.ts";
import { registerBuiltInAnimation } from "../animator/graph_library.ts";
import {
  FACE_HOLD_S,
  loadFaceExpressionSystem,
  type ToyFigureFaceExpression,
} from "./face_expression.ts";
import { TOY_FIGURE_GRAPH_ID } from "./toy_figure_graph.ts";
import { TOY_FIGURE_GRAPH, toyFigureMeshMeta } from "./toy_figure_graph_document.ts";
import { TOY_FIGURE_MESH_ID } from "./toy_figure_rig.ts";

// The System's body loads lazily (M21 §2.3); these tests count Ticks from the first one.
await loadFaceExpressionSystem();

/** A Simulation with the built-in Toy Figure graph and one figure on it. */
function figureSimulation(
  options: { blinkSeed?: number; reduceMotion?: boolean; animated?: boolean } = {},
): { sim: Simulation; id: EntityId } {
  const { sim } = animatorSimulation({ graphs: [], style: "storybook" });
  registerBuiltInAnimation(sim.world, [TOY_FIGURE_GRAPH], {
    [TOY_FIGURE_MESH_ID]: toyFigureMeshMeta(),
  });
  if (options.reduceMotion === true) sim.world.resource("style").push("reduceMotion");
  const figure = sim.world.spawn({
    ...(options.animated === false ? {} : { animator: { graph: TOY_FIGURE_GRAPH_ID } }),
    toyFigureFace: { blinkSeed: options.blinkSeed ?? 3 },
  });
  return { sim, id: figure.id };
}

/** The expression after each of `ticks` Ticks. */
function record(sim: Simulation, id: EntityId, ticks: number): ToyFigureFaceExpression[] {
  const shown: ToyFigureFaceExpression[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step(1);
    shown.push(sim.world.get(id)!.toyFigureFace!.expression);
  }
  return shown;
}

/** Runs of equal values: [value, length][]. */
function runs<T>(values: readonly T[]): [T, number][] {
  const out: [T, number][] = [];
  for (const value of values) {
    const last = out.at(-1);
    if (last !== undefined && last[0] === value) last[1]++;
    else out.push([value, 1]);
  }
  return out;
}

Deno.test("a seeded blink closes the eyes for 0.12 s every 2–5 s", () => {
  const { sim, id } = figureSimulation({ animated: false });
  try {
    const shown = record(sim, id, 60 * 20);
    const blinks = runs(shown).filter(([value]) => value === "blink");
    assert(blinks.length >= 4 && blinks.length <= 10, `${blinks.length} blinks in 20 s`);
    for (const [, length] of blinks) assertEquals(length, 7); // round(0.12 s × 60)
    const gaps = runs(shown).filter(([value]) => value === "neutral").slice(1, -1);
    for (const [, length] of gaps) assert(length >= 2 * 60 && length <= 5 * 60);
  } finally {
    sim.dispose();
  }
});

Deno.test("the blink rhythm follows blinkSeed", () => {
  const rhythm = (blinkSeed: number) => {
    const { sim, id } = figureSimulation({ blinkSeed, animated: false });
    try {
      return record(sim, id, 60 * 12).join();
    } finally {
      sim.dispose();
    }
  };
  assertEquals(rhythm(5), rhythm(5));
  assert(rhythm(5) !== rhythm(6));
});

Deno.test("face.* events switch the face and hold it", () => {
  const { sim, id } = figureSimulation({ blinkSeed: 11 });
  try {
    sim.step(2);
    fireAnimatorTrigger(sim.world, id, "victory");
    const shown = record(sim, id, 120);
    const first = shown.indexOf("happy");
    assert(first >= 0 && first < 4, `happy at Tick ${first}`);
    const held = runs(shown.slice(first))[0];
    assertEquals(held[0], "happy");
    assertEquals(held[1], Math.round(FACE_HOLD_S.happy * 60));

    fireAnimatorTrigger(sim.world, id, "hurt");
    const hurt = record(sim, id, 60);
    assert(hurt.slice(1, 30).every((value) => value === "hurt"), hurt.join());
  } finally {
    sim.dispose();
  }
});

Deno.test("talking flaps the mouth at 8 Hz", () => {
  const { sim, id } = figureSimulation();
  try {
    sim.step(2);
    setAnimatorParam(sim.world, id, "talking", true);
    const shown = record(sim, id, 120).slice(30);
    assert(shown.every((value) => value === "talkA" || value === "talkB"), shown.join());
    const flaps = runs(shown).slice(1, -1);
    assert(flaps.length >= 8);
    for (const [, length] of flaps) assert(length >= 7 && length <= 8, `${length} Ticks`);
    setAnimatorParam(sim.world, id, "talking", false);
    const after = record(sim, id, 60).slice(30);
    assert(after.every((value) => value === "neutral" || value === "blink"), after.join());
  } finally {
    sim.dispose();
  }
});

Deno.test("reduced motion keeps blinks and holds a static talkA", () => {
  const blinking = figureSimulation({ reduceMotion: true, animated: false });
  try {
    assert(record(blinking.sim, blinking.id, 60 * 8).includes("blink"));
  } finally {
    blinking.sim.dispose();
  }
  const { sim, id } = figureSimulation({ reduceMotion: true });
  try {
    sim.step(2);
    setAnimatorParam(sim.world, id, "talking", true);
    const shown = record(sim, id, 90).slice(30);
    assert(shown.every((value) => value === "talkA"), shown.join());
  } finally {
    sim.dispose();
  }
});
