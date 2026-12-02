/**
 * MeshData → geometry (§11.2): worker arrays are used without copying (color is computed),
 * `outlineNormal` is the normal, draw geometries share the part's attributes, disposing a draw
 * that is not the last one leaves the shared attributes alone, and the bounding sphere is
 * accumulated in apply slices and copied into every draw.
 *
 * @module
 */

import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { roundedBox } from "@toyart/procgen/generators";
import { ColorResolver } from "../color_resolver.ts";
import { three } from "../particles/renderable_test_kit.ts";
import {
  accumulatePartBounds,
  createGeneratedPartGeometry,
  disposeDrawGeometry,
  drawGeometry,
  FALLBACK_GENERATED_FAMILY,
  generatedFamily,
} from "./generated_geometry.ts";

const PART = roundedBox({
  slot: "cream",
  family: "wood",
  size: { x: 1, y: 0.5, z: 1 },
});

Deno.test("generated geometry: shares the worker's arrays; color is computed, sway attached", () => {
  const shared = createGeneratedPartGeometry(three, PART, new ColorResolver());
  assertEquals(shared.family, "wood");
  assertEquals(shared.vertexCount, PART.positions.length / 3);
  assertStrictEquals(shared.attributes.position.array, PART.positions);
  assertStrictEquals(shared.attributes.normal.array, PART.normals);
  assertStrictEquals(shared.attributes.sway.array, PART.sway);
  assertStrictEquals(shared.attributes.color.array, shared.colors);
  assertEquals(shared.colors.length, PART.positions.length);
  const geometry = drawGeometry(three, shared);
  assertStrictEquals(geometry.getAttribute("outlineNormal"), shared.attributes.normal);
  assertStrictEquals(geometry.getAttribute("sway"), shared.attributes.sway);
});

Deno.test("generated geometry: a non-last draw detaches the shared attributes before dispose", () => {
  const shared = createGeneratedPartGeometry(three, PART, new ColorResolver());
  const first = drawGeometry(three, shared);
  const second = drawGeometry(three, shared);
  disposeDrawGeometry(first, false);
  assertEquals(Object.keys((first as unknown as { attributes: object }).attributes), []);
  disposeDrawGeometry(second, true);
  assertStrictEquals(second.getAttribute("position"), shared.attributes.position);
});

Deno.test("generated geometry: an unknown Material Family draws as clay", () => {
  assertEquals(generatedFamily("felt"), "felt");
  assertEquals(generatedFamily("no-such-family"), FALLBACK_GENERATED_FAMILY);
});

Deno.test("generated geometry: the bounding sphere grows in slices; each draw gets a copy", () => {
  const shared = createGeneratedPartGeometry(three, PART, new ColorResolver());
  const half = Math.floor(shared.vertexCount / 2);
  accumulatePartBounds(three, shared, 0, half);
  assertEquals(shared.boundingSphere, null, "not before every vertex is in the box");
  accumulatePartBounds(three, shared, half, shared.vertexCount);
  const sphere = shared.boundingSphere as unknown as {
    center: { x: number; y: number; z: number };
    radius: number;
  };
  const positions = PART.positions;
  for (let offset = 0; offset < positions.length; offset += 3) {
    const distance = Math.hypot(
      positions[offset] - sphere.center.x,
      positions[offset + 1] - sphere.center.y,
      positions[offset + 2] - sphere.center.z,
    );
    assert(distance <= sphere.radius + 1e-6, `vertex ${offset / 3} inside`);
  }
  const geometry = drawGeometry(three, shared);
  assertEquals(geometry.boundingSphere, shared.boundingSphere);
  assert(geometry.boundingSphere !== shared.boundingSphere, "each draw has its own copy");
});
