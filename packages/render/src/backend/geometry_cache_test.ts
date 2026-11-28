/**
 * Every cached geometry carries the smoothed `outlineNormal` attribute (M03 contract §6.1, §7.1),
 * so the attribute set is fixed and hulls never need another geometry variant. Uses the real
 * three.js geometry classes (no renderer, no GPU).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { GeometryCache, type MeshShape } from "./geometry_cache.ts";
import type { ThreeModule } from "./three_types.ts";
import type { IndexedGeometry } from "./materials/toy_three.ts";

const three = (await import("three/webgpu")) as unknown as ThreeModule;

const SHAPES: readonly [MeshShape, number][] = [
  ["box", 0],
  ["sphere", 0],
  ["cone", 0],
  ["cylinder", 0],
  ["cylinder", 0.05],
  ["roundedBox", 0.08],
  ["capsule", 0],
  ["torus", 0],
];

Deno.test("every cached geometry has position, normal and a unit outlineNormal per vertex", () => {
  const cache = new GeometryCache(three);
  const size = { x: 1.2, y: 0.8, z: 0.6 };
  for (const [shape, cornerRadius] of SHAPES) {
    const key = GeometryCache.keyOf(shape, size, cornerRadius);
    const geometry = cache.acquire(key, shape, size, cornerRadius) as unknown as IndexedGeometry;
    for (const name of ["position", "normal", "outlineNormal"]) {
      assert(geometry.hasAttribute(name), `${shape}: ${name}`);
    }
    const outline = geometry.getAttribute("outlineNormal");
    assertEquals(outline.count, geometry.getAttribute("position").count, shape);
    for (let vertex = 0; vertex < outline.count; vertex++) {
      const length = Math.hypot(outline.getX(vertex), outline.getY(vertex), outline.getZ(vertex));
      assert(Math.abs(length - 1) < 1e-4, `${shape} vertex ${vertex}: |n| = ${length}`);
    }
  }
  cache.dispose();
});

Deno.test("a box's coincident corner vertices share one outline normal (no cracks)", () => {
  const cache = new GeometryCache(three);
  const geometry = cache.acquire(
    "box",
    "box",
    { x: 1, y: 1, z: 1 },
    0,
  ) as unknown as IndexedGeometry;
  const position = geometry.getAttribute("position");
  const outline = geometry.getAttribute("outlineNormal");
  const byCorner = new Map<string, string>();
  for (let vertex = 0; vertex < position.count; vertex++) {
    const corner = `${position.getX(vertex)},${position.getY(vertex)},${position.getZ(vertex)}`;
    const normal = [outline.getX(vertex), outline.getY(vertex), outline.getZ(vertex)]
      .map((value) => value.toFixed(5))
      .join(",");
    const seen = byCorner.get(corner);
    if (seen !== undefined) assertEquals(normal, seen, corner);
    byCorner.set(corner, normal);
  }
  assertEquals(byCorner.size, 8);
  cache.dispose();
});
