import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { everyPartHasBuilder } from "./figure_parts.ts";
import {
  randomToyFigureSpec,
  toyFigureParams,
  toyFigureSpecOfParams,
  toyFigureSpecProblems,
  validateToyFigureSpec,
} from "./toy_figure_rules.ts";

Deno.test("randomToyFigureSpec is pure, valid and varies with the seed", () => {
  for (const archetype of ["humanoid", "critter"] as const) {
    const specs = Array.from({ length: 32 }, (_, seed) => randomToyFigureSpec(seed, archetype));
    for (const spec of specs) assertEquals(toyFigureSpecProblems(spec), []);
    assertEquals(randomToyFigureSpec(9, archetype), randomToyFigureSpec(9, archetype));
    assertEquals(new Set(specs.map((spec) => JSON.stringify(spec))).size, 32);
    for (const spec of specs) {
      assertEquals(spec.archetype, archetype);
      if (archetype === "critter") assert(spec.height >= 0.5 && spec.height <= 0.75);
      else assert(spec.height >= 0.9 && spec.height <= 1.15);
    }
  }
});

Deno.test("toyFigureSpecProblems names archetype, ranges, parts, slots, face and detail", () => {
  const problems = toyFigureSpecProblems({
    archetype: "robot",
    height: 3,
    headScale: -1,
    limbThickness: 0.5,
    bodyRoundness: 0.5,
    legLength: 2,
    parts: { hat: "top-hat", hair: null, tool: null, backpack: null, cape: "red" },
    colors: { body: "coral", accent: "Coral", skin: "cream" },
    face: { eyes: "star", mouth: "smile" },
    detail: 4,
  });
  const fields = problems.map((problem) => problem.split(":")[0]);
  assertEquals(fields, [
    "archetype",
    "height",
    "headScale",
    "legLength",
    "parts.cape",
    "parts.hat",
    "colors.accent",
    "colors.face",
    "face.eyes",
    "detail",
  ]);
  assertEquals(toyFigureSpecProblems(null), ["the spec is not an object"]);
  const error = assertThrows(() => validateToyFigureSpec({}, "test"));
  assert(isToyArtError(error, "TAE7964"));
  assert(error.message.includes("test: invalid Toy Figure spec"));
});

Deno.test("params drop absent parts and turn back into the same spec", () => {
  const spec = { ...randomToyFigureSpec(4, "humanoid") };
  spec.parts = { hat: "cap", hair: null, tool: "flag", backpack: null };
  const params = toyFigureParams(spec);
  assertEquals(params.parts, { hat: "cap", tool: "flag" });
  assertEquals(toyFigureSpecOfParams(params), spec);
});

Deno.test("every part of FIGURE_PARTS has a builder", () => {
  assert(everyPartHasBuilder());
});
