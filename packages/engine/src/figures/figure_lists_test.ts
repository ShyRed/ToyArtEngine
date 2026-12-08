/**
 * Lists the layering makes two packages repeat (M21 §15): animation cannot import procgen, so its
 * `toyFigureFace` expressions and Toy Rig bones repeat procgen's; render and procgen hold the
 * figure budgets per Quality. The engine sees all of them.
 */

import { assertEquals } from "@std/assert";
import {
  TOY_FIGURE_FACE_EXPRESSIONS,
  TOY_FIGURE_MESH_ID,
  TOY_FIGURE_RIG_BONES,
} from "@toyart/animation";
import { FACE_EXPRESSIONS, TOY_RIG_BONES } from "@toyart/procgen";
import { FACE_ATLAS_CELL_PX, FIGURE_TRIANGLE_BUDGETS } from "@toyart/procgen/generators";
import { QUALITY_LEVELS, qualitySettings, TOY_FIGURE_MESH_ASSET } from "@toyart/render";
import { ToyFigure, toyFigureSpecOf } from "./toy_figure_component.ts";

Deno.test("toyFigureFace expressions equal procgen's FACE_EXPRESSIONS", () => {
  assertEquals([...TOY_FIGURE_FACE_EXPRESSIONS], [...FACE_EXPRESSIONS]);
});

Deno.test("animation's Toy Rig bones and mesh id equal procgen's and render's", () => {
  assertEquals([...TOY_FIGURE_RIG_BONES], [...TOY_RIG_BONES]);
  assertEquals(TOY_FIGURE_MESH_ID, TOY_FIGURE_MESH_ASSET);
});

Deno.test("figure triangle budgets and face cells follow the Quality Presets' figure rows", () => {
  for (const level of QUALITY_LEVELS) {
    const settings = qualitySettings(level);
    assertEquals(FIGURE_TRIANGLE_BUDGETS[settings.figureDetail], settings.figureTriangles, level);
  }
  assertEquals([...FACE_ATLAS_CELL_PX], [64, 128, 128, 256]);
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
