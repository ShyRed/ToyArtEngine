import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { MESH_GENERATORS } from "../generators/mesh_generators.ts";
import { SIDE_EAST, SIDE_NORTH, SIDE_SOUTH, SIDE_WEST } from "../kit/kit_piece_kinds.ts";
import { type GeneratedMesh, meshTriangleCount, validateGeneratedMesh } from "../mesh/mesh_data.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { collectRecipeProblems } from "../recipes/recipe_rules.ts";
import type { ValidationProblem } from "@toyart/core";
import { scallopFactor } from "./scallop.ts";
import { fernFronds } from "../plants/plant_forms.ts";

const registry = createGeneratorRegistry(MESH_GENERATORS);
const run = (name: string, params: Record<string, unknown>, seed = 3) => {
  const mesh = registry.run<GeneratedMesh>(name, seed, params);
  validateGeneratedMesh(mesh);
  return mesh;
};
const families = (mesh: GeneratedMesh) => mesh.parts.map((part) => part.family).sort();

Deno.test("scallopFactor: 1 on a crest, 1 − depth in a notch, a circle without lobes", () => {
  assertAlmostEquals(scallopFactor(0, 6, 0.2), 1);
  assertAlmostEquals(scallopFactor(Math.PI / 6, 6, 0.2), 0.8);
  assertEquals(scallopFactor(1.234, 0, 0.2), 1);
  assertEquals(scallopFactor(1.234, 6, 0), 1);
});

Deno.test("plant@2 layered trees stack 2–5 felt clumps on a wood trunk within their height", () => {
  for (const canopyCount of [1, 3, 8]) {
    const mesh = run("plant", { form: "layeredTree", height: 3, canopyCount, scallops: 7 });
    assertEquals(families(mesh), ["felt", "wood"]);
    assert(mesh.bounds.max.y <= 3.15 && mesh.bounds.max.y > 2.6, `${mesh.bounds.max.y}`);
    assertEquals(mesh.parts.find((p) => p.family === "felt")!.bake?.recipe, "paintedStrokes");
    assertEquals(mesh.parts.find((p) => p.family === "wood")!.bake?.recipe, "grain");
  }
  const smooth = run("plant", { form: "layeredTree", scallops: 0 });
  const scalloped = run("plant", { form: "layeredTree", scallops: 9 });
  assertNotEquals(hashGeneratedMesh(smooth), hashGeneratedMesh(scalloped));
});

Deno.test("plant@2 fan palms and ferns: fronds sway from 0 at the root to 1 at the tip", () => {
  const palm = run("plant", { form: "fanPalm", height: 3 });
  assertEquals(families(palm), ["felt", "wood"]);
  const fern = run("plant", { form: "fern", height: 0.5 });
  assertEquals(families(fern), ["felt"]);
  const sway = fern.parts[0].sway;
  assert(Math.min(...sway) < 0.1 && Math.max(...sway) > 0.9);
  assert(fern.bounds.max.y < 0.6 && fern.bounds.min.y > -0.01);
});

Deno.test("plant@2 ferns keep fewer fronds at mesh lod 1 and 2, every frond at lod 0", () => {
  assertEquals([5, 9, 12].map((n) => fernFronds(n, 0)), [5, 9, 12]);
  assertEquals([5, 9, 12].map((n) => fernFronds(n, 1)), [3, 5, 7]);
  assertEquals([5, 9, 12].map((n) => fernFronds(n, 2)), [3, 4, 5]);
  const params = { form: "fern", height: 0.5, canopyCount: 5 };
  const lod = (level: 0 | 1 | 2) =>
    registry.run<GeneratedMesh>("plant", 3, params, level === 0 ? undefined : { lod: level });
  const [near, mid, far] = [lod(0), lod(1), lod(2)];
  assertEquals(hashGeneratedMesh(near), hashGeneratedMesh(run("plant", params)), "lod 0 as before");
  const frondTriangles = meshTriangleCount(near) / 9;
  assertEquals(meshTriangleCount(mid), 5 * frondTriangles);
  assertEquals(meshTriangleCount(far), 4 * frondTriangles);
  // The rosette keeps its reach: the far fern spans at least 80 % of the near one.
  const span = (mesh: GeneratedMesh) => mesh.bounds.max.x - mesh.bounds.min.x;
  assert(span(far) > 0.8 * span(near), `${span(far)} vs ${span(near)}`);
});

Deno.test("plant@2 keeps the plant@1 forms: no bake, and a single flower without a cluster", () => {
  const flower = run("plant", { form: "flower", height: 0.25 });
  assertEquals(flower.parts.map((part) => part.bake), [null]);
  const cluster = run("plant", { form: "flower", height: 0.25, clusterCount: 3 });
  assert(meshTriangleCount(cluster) > 2.5 * meshTriangleCount(flower));
});

Deno.test("mushroom@1: a vinyl cap over a clay stem; a cluster has more mushrooms", () => {
  const one = run("mushroom", { height: 1.2, capRadius: 0.6, scallops: 8 });
  assertEquals(families(one), ["clay", "vinyl"]);
  assertAlmostEquals(one.bounds.min.y, 0, 1e-4);
  assert(one.bounds.max.y > 1 && one.bounds.max.y < 1.4, `${one.bounds.max.y}`);
  const cap = one.parts.find((part) => part.family === "vinyl")!;
  assertEquals(cap.slots, ["tomato", "cream"]);
  const cluster = run("mushroom", { count: 4, spots: 0 });
  const single = run("mushroom", { count: 1, spots: 0 });
  assertAlmostEquals(meshTriangleCount(cluster) / meshTriangleCount(single), 4, 1e-9);
});

Deno.test("cactus@1: arms only on columns; a stem crown makes a wood part", () => {
  const column = run("cactus", { form: "column", arms: 0 });
  const armed = run("cactus", { form: "column", arms: 3 });
  assert(meshTriangleCount(armed) > meshTriangleCount(column));
  const barrel = run("cactus", { form: "barrel", arms: 3 });
  assertEquals(
    meshTriangleCount(barrel),
    meshTriangleCount(run("cactus", { form: "barrel", arms: 0 })),
  );
  const gourd = run("cactus", { form: "barrel", crown: "stem", family: "vinyl", ribs: 8 });
  assertEquals(families(gourd), ["vinyl", "wood"]);
  assertEquals(run("cactus", { crown: "flower" }).parts.length, 1); // felt body and petals
});

Deno.test("rockStack@1: stacks grow with count, cliffs roll a felt lip per tier, bones lie flat", () => {
  const low = run("rockStack", { form: "stack", count: 1, size: 1, squash: 0.4 });
  const high = run("rockStack", { form: "stack", count: 4, size: 1, squash: 0.4 });
  assert(high.bounds.max.y > 2.5 * low.bounds.max.y);
  assertEquals(high.parts[0].bake?.recipe, "layerLines");
  const cliff = run("rockStack", { form: "cliffTier", height: 2, tiers: 2 });
  assertEquals(families(cliff), ["clay", "felt"]);
  assert(cliff.bounds.max.y > 1.95 && cliff.bounds.max.y < 2.2);
  const bones = run("rockStack", { form: "bones", count: 2, size: 0.5, slot: "cream" });
  assert(bones.bounds.max.y < 0.2, `${bones.bounds.max.y}`);
});

Deno.test("kitPiece@2 ledges: open sides get faces and a felt lip, closed sides stay flush", () => {
  for (const piece of ["scallopedLedge", "roundedStoneLedge"]) {
    const open = run("kitPiece", { piece, sides: 0, height: 0.6, trimSlot: "felt-grass" });
    assertEquals(families(open), ["clay", "felt"]);
    const closed = run("kitPiece", {
      piece,
      sides: SIDE_NORTH | SIDE_EAST | SIDE_SOUTH | SIDE_WEST,
      height: 0.6,
    });
    assertEquals(families(closed), ["clay"]);
    assert(meshTriangleCount(closed) < meshTriangleCount(open));
    assertAlmostEquals(closed.bounds.max.x, 0.5, 1e-6);
  }
});

Deno.test("a Recipe's optional impostor flag must be a boolean", () => {
  const recipe = {
    name: "tree.test",
    doc: "",
    tags: [],
    generator: "plant",
    generatorVersion: 2,
    extends: null,
    seed: null,
    params: {},
    steps: [],
  };
  const problems = (body: unknown) => {
    const out: ValidationProblem[] = [];
    collectRecipeProblems(body, undefined, out);
    return out.map((problem) => problem.path);
  };
  assertEquals(problems(recipe), []);
  assertEquals(problems({ ...recipe, impostor: true }), []);
  assertEquals(problems({ ...recipe, impostor: "yes" }), ["impostor"]);
});
