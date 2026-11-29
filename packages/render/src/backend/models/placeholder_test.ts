/**
 * The checker toy block (AST-13, M04 §12.7): sized to the manifest bounds (0.6 m cube on the floor
 * without an entry), a rounded box with the `placeholder` material kind of `cream` and `hazard`,
 * always outlined with the `hazard` role unless the Entity has its own readability role.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { hullRolesFor } from "../../outline/outline_params.ts";
import { GeometryCache } from "../geometry_cache.ts";
import { PLACEHOLDER_ACCENT, ToyMaterials } from "../materials/toy_materials.ts";
import { Hulls } from "../outline/hull_meshes.ts";
import { StyleUniforms } from "../style_uniforms.ts";
import { readModelStyle } from "./model_slot.ts";
import { three } from "./model_test_kit.ts";
import {
  createPlaceholder,
  PLACEHOLDER_SIZE_M,
  placeholderBounds,
  placeholderParts,
  releasePlaceholder,
} from "./placeholder.ts";

function context() {
  const uniforms = new StyleUniforms(three);
  let id = -1;
  return {
    three,
    geometries: new GeometryCache(three),
    materials: new ToyMaterials(three, uniforms.shared),
    // Hulls only for the limited roles: the block is outlined anyway ("always").
    hulls: new Hulls(three, hullRolesFor("limited")),
    nextHullId: () => id--,
  };
}

Deno.test("without a manifest entry the block is a 0.6 m cube standing on the floor", () => {
  const bounds = placeholderBounds(undefined);
  assertEquals(bounds.min.y, 0);
  assertEquals(bounds.max.y, PLACEHOLDER_SIZE_M);
  const ctx = context();
  const block = createPlaceholder(ctx, bounds, readModelStyle(undefined));
  assertEquals(block.mesh.scale.y, 0.6);
  assertAlmostEquals(block.mesh.position.y, 0.3, 1e-12, "standing on the floor pivot");
});

Deno.test("the block fills the missing Asset's manifest bounds", () => {
  const ctx = context();
  const bounds = { min: { x: -0.4, y: 0, z: -0.3 }, max: { x: 0.4, y: 0.6, z: 0.3 } };
  const block = createPlaceholder(ctx, bounds, readModelStyle(undefined));
  assertEquals([block.size.x, block.size.y, block.size.z], [0.8, 0.6, 0.6]);
});

Deno.test("placeholder material: cream with the hazard accent; always outlined, hazard role by default", () => {
  const style = readModelStyle(undefined);
  const parts = placeholderParts(style);
  assertEquals([parts.kind, parts.colorRef, parts.roleClass], ["placeholder", "cream", "gameplay"]);
  assertEquals(PLACEHOLDER_ACCENT, "hazard");
  const ctx = context();
  const block = createPlaceholder(ctx, placeholderBounds(undefined), style);
  assertEquals(block.hull.role, "hazard");
  assertEquals(block.hull.outline, "always");
  assertEquals(ctx.hulls.count, 1, "outlined even where the Quality Preset outlines fewer roles");
  assertEquals(block.materialEntry.accent !== null, true);
  const own = readModelStyle(undefined);
  own.role = "collectible";
  own.ownRole = true;
  assertEquals(createPlaceholder(ctx, placeholderBounds(undefined), own).hull.role, "collectible");
  releasePlaceholder(ctx, block);
  assertEquals(ctx.hulls.count, 1);
});
