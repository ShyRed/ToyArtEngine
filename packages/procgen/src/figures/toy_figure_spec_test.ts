import { assertEquals } from "@std/assert";
import { createNoopGenerationCache, openGenerationCache } from "../cache/generation_cache.ts";
import { computeMeshDetail } from "../mesh/mesh_detail.ts";
import { generatedMesh } from "../mesh/mesh_ops.ts";
import { quadMesh } from "../mesh/mesh_test_helpers.ts";
import { FACE_EXPRESSIONS } from "./face_atlas_spec.ts";
import { FIGURE_PARTS, TOY_RIG_BONES } from "./toy_figure_spec.ts";

Deno.test("the Toy Rig has 14 unique bones, root first", () => {
  assertEquals(TOY_RIG_BONES.length, 14);
  assertEquals(new Set(TOY_RIG_BONES).size, 14);
  assertEquals(TOY_RIG_BONES[0], "root");
});

Deno.test("every part slot offers at least four unique parts", () => {
  for (const parts of Object.values(FIGURE_PARTS)) {
    assertEquals(parts.length >= 4, true);
    assertEquals(new Set(parts).size, parts.length);
  }
});

Deno.test("seven face expressions fit the 4 x 2 atlas", () => {
  assertEquals(FACE_EXPRESSIONS.length, 7);
  assertEquals(FACE_EXPRESSIONS[0], "neutral");
});

Deno.test("the seams are inert: neutral mesh detail and a cache that misses", async () => {
  const mesh = generatedMesh([quadMesh()]);
  mesh.parts[0].detail.fill(0.5);
  computeMeshDetail(mesh);
  assertEquals([...mesh.parts[0].detail.subarray(0, 4)], [1, 0, 0, 0]);
  const cache = await openGenerationCache();
  await cache.put("bake", "k", new Uint8Array([1]));
  assertEquals(await cache.get("bake", "k"), null);
  assertEquals(cache.stats.misses, 1);
  assertEquals(createNoopGenerationCache().stats.hits, 0);
});
