/**
 * Smoothed outline normals (REN-09, M03 contract §7.1): coincident vertices share one averaged
 * normal, so hulls do not crack at hard edges.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { addOutlineNormals, smoothNormals } from "./smooth_normals.ts";

Deno.test("a box corner's three face normals average to the diagonal", () => {
  // The same corner position three times, once per face, each with its face normal.
  const positions = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  const normals = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const out = smoothNormals(positions, normals, new Float32Array(9));
  const diagonal = 1 / Math.sqrt(3);
  for (let i = 0; i < 9; i++) assertAlmostEquals(out[i], diagonal, 1e-6);
});

Deno.test("separate vertices keep their own normals", () => {
  const positions = [0, 0, 0, 1, 0, 0];
  const normals = [0, 1, 0, 0, 0, 1];
  assertEquals([...smoothNormals(positions, normals, new Float32Array(6))], normals);
});

Deno.test("an edge of two faces gets the 45° bisector; opposite normals keep their own", () => {
  const edge = smoothNormals([1, 1, 0, 1, 1, 0], [1, 0, 0, 0, 1, 0], new Float32Array(6));
  assertAlmostEquals(edge[0], Math.SQRT1_2, 1e-6);
  assertAlmostEquals(edge[1], Math.SQRT1_2, 1e-6);
  const flat = smoothNormals([0, 0, 0, 0, 0, 0], [0, 1, 0, 0, -1, 0], new Float32Array(6));
  assertEquals([...flat], [0, 1, 0, 0, -1, 0]);
});

Deno.test("positions within the weld tolerance merge", () => {
  const out = smoothNormals([0, 0, 0, 0.00001, 0, 0], [1, 0, 0, 0, 1, 0], new Float32Array(6));
  assertAlmostEquals(out[0], out[3], 1e-6);
  assertAlmostEquals(out[1], out[4], 1e-6);
});

Deno.test("addOutlineNormals reads interleaved, normalized Int16 attributes through getX/Y/Z (M04)", async () => {
  const { GltfAddons } = await import("../assets/load_gltf_addons.ts");
  const { fixtureBytes, three } = await import("../models/model_test_kit.ts");
  const { meshesOf } = await import("../assets/mesh_loader.ts");
  const gltf = await new GltfAddons().parse(await fixtureBytes(), null);
  const geometry = meshesOf(gltf.scene)[0].geometry;
  const normal = geometry.attributes.normal;
  assertEquals(normal.isInterleavedBufferAttribute, true, "the importer output is interleaved");
  addOutlineNormals(three, geometry);
  const outline = geometry.attributes.outlineNormal;
  for (let i = 0; i < outline.count; i++) {
    const length = Math.hypot(outline.getX(i), outline.getY(i), outline.getZ(i));
    assertAlmostEquals(length, 1, 1e-3);
    const dot = outline.getX(i) * normal.getX(i) + outline.getY(i) * normal.getY(i) +
      outline.getZ(i) * normal.getZ(i);
    assert(dot > 0, `vertex ${i}: the smoothed normal points the same way (dot ${dot})`);
  }
});
