/**
 * Lists the layering makes two packages repeat (M21 §15): animation cannot import procgen, so its
 * `toyFigureFace` expressions repeat procgen's `FACE_EXPRESSIONS`. The engine sees both.
 */

import { assertEquals } from "@std/assert";
import { TOY_FIGURE_FACE_EXPRESSIONS } from "@toyart/animation";
import { FACE_EXPRESSIONS } from "@toyart/procgen";
import { ToyFigure, toyFigureSpecOf } from "./toy_figure_component.ts";

Deno.test("toyFigureFace expressions equal procgen's FACE_EXPRESSIONS", () => {
  assertEquals([...TOY_FIGURE_FACE_EXPRESSIONS], [...FACE_EXPRESSIONS]);
});

Deno.test("toyFigure defaults to a random humanoid on the built-in graph", () => {
  assertEquals(ToyFigure.name, "toyFigure");
  assertEquals(ToyFigure.fields.archetype.default, "humanoid");
  assertEquals(ToyFigure.fields.graph.default, "anim.toy-figure");
  assertEquals(toyFigureSpecOf({ archetype: "critter", seed: 3, graph: "anim.toy-figure" }), null);
});

Deno.test("toyFigureSpecOf turns absent parts into null", () => {
  const spec = toyFigureSpecOf({
    archetype: "humanoid",
    seed: 1,
    graph: "anim.toy-figure",
    spec: {
      archetype: "critter",
      height: 0.6,
      headScale: 0.5,
      limbThickness: 0.5,
      bodyRoundness: 0.7,
      legLength: 0.3,
      parts: { hat: "cap" },
      colors: { body: "coral", accent: "cream", skin: "cream", face: "ink" },
      face: { eyes: "dot", mouth: "smile" },
      detail: 1,
    },
  });
  assertEquals(spec?.parts, { hat: "cap", hair: null, tool: null, backpack: null });
  assertEquals(spec?.archetype, "critter");
});
