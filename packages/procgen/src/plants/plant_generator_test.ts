import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { type GeneratedMesh, type MeshData, validateGeneratedMesh } from "../mesh/mesh_data.ts";
import { plant } from "./plant_generator.ts";

const registry = createGeneratorRegistry([plant as never]);
const run = (params: Record<string, unknown>, seed = 1) =>
  registry.run<GeneratedMesh>("plant", seed, params);

function swayRange(part: MeshData): [number, number] {
  return [Math.min(...part.sway), Math.max(...part.sway)];
}

Deno.test("trees have a wood trunk and felt canopies within their height", () => {
  for (const canopyShape of ["round", "cone", "puff"]) {
    const mesh = run({ form: "tree", height: 3, canopyShape });
    validateGeneratedMesh(mesh);
    assertEquals(mesh.parts.map((part) => part.family).sort(), ["felt", "wood"]);
    assert(
      mesh.bounds.max.y <= 3.2 && mesh.bounds.max.y > 2.4,
      `${canopyShape}: ${mesh.bounds.max.y}`,
    );
    assertAlmostEquals(mesh.bounds.min.y, 0, 0.02);
  }
});

Deno.test("sway: wood 0 at the base up to 0.3, canopies 0.4..1", () => {
  const mesh = run({ form: "tree", branchLevels: 2 });
  const wood = mesh.parts.find((part) => part.family === "wood")!;
  const felt = mesh.parts.find((part) => part.family === "felt")!;
  const [woodMin, woodMax] = swayRange(wood);
  assertEquals(woodMin, 0);
  assert(woodMax <= 0.3 + 1e-6 && woodMax > 0.2);
  const [feltMin, feltMax] = swayRange(felt);
  assert(feltMin >= 0.4 - 1e-6 && feltMax <= 1 + 1e-6);
});

Deno.test("trees keep a thick trunk: radius at least 6 % of the height", () => {
  const mesh = run({ form: "tree", height: 4, trunkRadius: 0.01, canopyShape: "cone" });
  const wood = mesh.parts.find((part) => part.family === "wood")!;
  let radius = 0;
  for (let i = 0; i < wood.positions.length; i += 3) {
    if (wood.positions[i + 1] < 0.3) {
      radius = Math.max(radius, Math.hypot(wood.positions[i], wood.positions[i + 2]));
    }
  }
  assert(radius >= 0.24 - 1e-3, `trunk radius ${radius}`);
});

Deno.test("tufts are 3–7 felt blades swaying from root (0) to tip (1)", () => {
  for (const seed of [1, 2, 3, 4]) {
    const mesh = run({ form: "tuft", height: 0.25, canopyCount: 5 }, seed);
    validateGeneratedMesh(mesh);
    assertEquals(mesh.parts.length, 1);
    const triangles = mesh.parts[0].indices.length / 3;
    assert(triangles >= 12 && triangles <= 28, `${triangles} triangles`);
    const [min, max] = swayRange(mesh.parts[0]);
    assertEquals(min, 0);
    assertAlmostEquals(max, 1);
  }
});

Deno.test("flowers use the accent slot for petals; bushes are felt only", () => {
  const flower = run({ form: "flower", height: 0.25, accentSlot: "cream", trunkSlot: "sunflower" });
  assert(flower.parts[0].slots.includes("cream"));
  assert(flower.parts[0].slots.includes("sunflower"));
  const bush = run({ form: "bush", height: 0.8 });
  assertEquals(bush.parts.map((part) => part.family), ["felt"]);
  assertAlmostEquals(bush.bounds.max.y, 0.8, 0.15);
});
