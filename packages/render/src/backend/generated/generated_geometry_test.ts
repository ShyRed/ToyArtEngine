/**
 * MeshData → geometry (§11.2): worker arrays are used without copying (color is computed),
 * `outlineNormal` is the normal, draw geometries share the part's attributes, and disposing a
 * draw that is not the last one leaves the shared attributes alone.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import { roundedBox } from "@toyart/procgen/generators";
import { ColorResolver } from "../color_resolver.ts";
import { three } from "../particles/renderable_test_kit.ts";
import {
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
