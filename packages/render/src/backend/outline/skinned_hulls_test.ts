/**
 * Skinned hulls (REN-28, M04 §12.5): the hull of a skinned primitive is a `SkinnedMesh` bound to
 * the source's skeleton and bind matrix, sharing its influences array, and drawing a hull geometry
 * that shares position, skin attributes, index and the de-interleaved morph attributes, with the
 * smoothed outline normal as its `normal`. One hull geometry per source geometry.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import { meshesOf } from "../assets/mesh_loader.ts";
import { loadFixtureAsset, three } from "../models/model_test_kit.ts";
import type { Material } from "../three_types.ts";
import type { SkinnedMesh, TraversableObject } from "../three_types_skinning.ts";
import { createSkinnedHull, skinnedHullGeometry } from "./skinned_hulls.ts";
import { renderPassTagOf } from "../passes/render_pass_tags.ts";

Deno.test("a skinned hull shares skin, index and morph data and extrudes along the outline normal", async () => {
  const asset = await loadFixtureAsset();
  const root = asset.instantiate();
  const source = meshesOf(root)[0] as SkinnedMesh;
  const material = new three.MeshStandardNodeMaterial() as unknown as Material;
  const hull = createSkinnedHull(three, source, material);
  assertEquals(hull.isSkinnedMesh, true);
  assertStrictEquals(hull.skeleton, source.skeleton);
  assertEquals(Array.from(hull.bindMatrix.elements), Array.from(source.bindMatrix.elements));
  assertStrictEquals(hull.morphTargetInfluences, source.morphTargetInfluences);
  assertStrictEquals(hull.morphTargetDictionary, source.morphTargetDictionary);
  const g = hull.geometry;
  const s = source.geometry;
  for (const name of ["position", "skinIndex", "skinWeight"]) {
    assertStrictEquals(g.attributes[name], s.attributes[name], name);
  }
  assertStrictEquals(g.attributes.normal, s.attributes.outlineNormal);
  assertStrictEquals(g.index, s.index);
  assertStrictEquals(g.morphAttributes.position, s.morphAttributes.position);
  assertEquals(g.morphTargetsRelative, s.morphTargetsRelative);
  assertEquals(hull.castShadow, false);
  assertEquals(renderPassTagOf(hull), "outline", "tagged for the pass report (M24 §4.2)");
});

Deno.test("instances of one Asset share each primitive's hull geometry", async () => {
  const asset = await loadFixtureAsset();
  const a = meshesOf(asset.instantiate())[1];
  const b = meshesOf(asset.instantiate() as TraversableObject)[1];
  assertStrictEquals(
    skinnedHullGeometry(three, a.geometry),
    skinnedHullGeometry(three, b.geometry),
  );
});
