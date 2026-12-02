import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { type GeneratedMesh, meshTriangleCount, validateGeneratedMesh } from "../mesh/mesh_data.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { rock } from "./rock_generator.ts";

const registry = createGeneratorRegistry([rock as never]);
const run = (params: Record<string, unknown>, seed = 1) =>
  registry.run<GeneratedMesh>("rock", seed, params);

Deno.test("a rock is one rigid part of its slot and family, squashed in Y", () => {
  const mesh = run({ size: 1, squash: 0.5, slot: "warm-gray", family: "clay" });
  validateGeneratedMesh(mesh);
  assertEquals(mesh.parts.length, 1);
  assertEquals(mesh.parts[0].slots, ["warm-gray"]);
  assert(mesh.parts[0].sway.every((sway) => sway === 0));
  assert(mesh.bounds.max.y < 0.7, `height ${mesh.bounds.max.y}`);
  assert(mesh.bounds.max.x > 0.4);
});

Deno.test("clusters spread count rocks; chunkiness lowers the detail", () => {
  const single = run({ count: 1, chunkiness: 0.1 });
  const cluster = run({ count: 6, spread: 1, chunkiness: 0.1 });
  assert(meshTriangleCount(cluster) > meshTriangleCount(single));
  assert(cluster.bounds.max.x - cluster.bounds.min.x > single.bounds.max.x - single.bounds.min.x);
  assert(meshTriangleCount(run({ chunkiness: 0.9 })) < meshTriangleCount(run({ chunkiness: 0.1 })));
});

Deno.test("flat shading duplicates vertices per face; seeds vary the shape", () => {
  const flat = run({ flatShaded: true, chunkiness: 0.9 });
  assertEquals(flat.parts[0].positions.length / 3, flat.parts[0].indices.length);
  assertNotEquals(hashGeneratedMesh(run({}, 1)), hashGeneratedMesh(run({}, 2)));
});
