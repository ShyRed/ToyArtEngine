/**
 * The checker toy block (AST-13, M04 §12.7): what a `model` draws while its Asset is unknown or
 * failed. A rounded box (corner radius 0.06 of its smallest size) filling the manifest `bounds` of
 * the missing Asset when the entry exists, else a {@link PLACEHOLDER_SIZE_M} cube standing on the
 * floor pivot; material kind `placeholder` (a 0.25 m world-space checker of the Palette Slots
 * `cream` and `hazard` through the toy lighting model); always outlined, with the `hazard` outline
 * unless the Entity has its own `readability` role.
 *
 * @module
 */

import { type Vec3, vec3 } from "@toyart/core";
import { type MaterialKeyParts, roleClassOf } from "../../materials/material_key.ts";
import { GeometryCache } from "../geometry_cache.ts";
import type { ToyMaterialEntry, ToyMaterials } from "../materials/toy_materials.ts";
import type { Hulls } from "../outline/hull_meshes.ts";
import type { Mesh, ThreeModule } from "../three_types.ts";
import type { ModelBounds } from "./bind_position.ts";
import type { MutableHullTarget } from "./model_instance.ts";
import type { ModelStyle } from "./model_slot.ts";

/** Edge of the block when the Asset has no manifest entry, meters. */
export const PLACEHOLDER_SIZE_M = 0.6;
/** Corner radius as a fraction of the smallest edge. */
export const PLACEHOLDER_CORNER_FRACTION = 0.06;
/** Smallest edge the block gets (flat Assets still show a visible block), meters. */
const MIN_EDGE_M = 0.05;

/** The block of a missing Asset. */
export interface Placeholder {
  readonly mesh: Mesh;
  readonly size: Readonly<Vec3>;
  materialEntry: ToyMaterialEntry;
  readonly hull: MutableHullTarget;
}

/** What placeholders are built with. */
export interface PlaceholderContext {
  readonly three: ThreeModule;
  readonly geometries: GeometryCache;
  readonly materials: ToyMaterials;
  readonly hulls: Hulls;
  nextHullId(): number;
}

/** The manifest bounds of the missing Asset, else the default block on the floor. */
export function placeholderBounds(bounds: ModelBounds | undefined): ModelBounds {
  if (bounds !== undefined) return bounds;
  const half = PLACEHOLDER_SIZE_M / 2;
  return { min: { x: -half, y: 0, z: -half }, max: { x: half, y: PLACEHOLDER_SIZE_M, z: half } };
}

/** The material key parts of the block. */
export function placeholderParts(style: Readonly<ModelStyle>): MaterialKeyParts {
  return {
    family: "vinyl",
    colorRef: "cream",
    roleClass: roleClassOf(placeholderRole(style)),
    parallaxLayer: style.parallaxLayer,
    rimScale: 1,
    kind: "placeholder",
  };
}

/** The outline role of the block: the Entity's own `readability` role, else `hazard`. */
export function placeholderRole(style: Readonly<ModelStyle>): ModelStyle["role"] {
  return style.ownRole ? style.role : "hazard";
}

/** Builds the block for `bounds` (a child of the slot's root, positioned in model space). */
export function createPlaceholder(
  ctx: PlaceholderContext,
  bounds: ModelBounds,
  style: Readonly<ModelStyle>,
): Placeholder {
  const size = vec3.create(
    Math.max(bounds.max.x - bounds.min.x, MIN_EDGE_M),
    Math.max(bounds.max.y - bounds.min.y, MIN_EDGE_M),
    Math.max(bounds.max.z - bounds.min.z, MIN_EDGE_M),
  );
  const corner = PLACEHOLDER_CORNER_FRACTION * Math.min(size.x, size.y, size.z);
  const key = GeometryCache.keyOf("roundedBox", size, corner);
  const geometry = ctx.geometries.acquire(key, "roundedBox", size, corner);
  const materialEntry = ctx.materials.acquireEntry(placeholderParts(style));
  const mesh = new ctx.three.Mesh(geometry, materialEntry.handle.material);
  mesh.name = "placeholder";
  // A model-space offset inside the slot's root (not a World Position: render sync places the root).
  mesh.position.set(
    (bounds.min.x + bounds.max.x) / 2,
    (bounds.min.y + bounds.max.y) / 2,
    (bounds.min.z + bounds.max.z) / 2,
  );
  mesh.scale.set(size.x, size.y, size.z);
  mesh.castShadow = style.castShadow;
  mesh.receiveShadow = style.receiveShadow;
  const hull: MutableHullTarget = {
    id: ctx.nextHullId(),
    object: mesh,
    role: placeholderRole(style),
    outline: "always",
    materialEntry,
  };
  ctx.hulls.update(hull);
  return { mesh, size, materialEntry, hull };
}

/** Re-keys the block's material and hull after a style change. */
export function restylePlaceholder(
  ctx: PlaceholderContext,
  placeholder: Placeholder,
  style: Readonly<ModelStyle>,
): void {
  const previous = placeholder.materialEntry;
  placeholder.materialEntry = ctx.materials.acquireEntry(placeholderParts(style));
  placeholder.mesh.material = placeholder.materialEntry.handle.material;
  ctx.materials.release(previous.handle.material);
  placeholder.hull.role = placeholderRole(style);
  placeholder.hull.materialEntry = placeholder.materialEntry;
  ctx.hulls.update(placeholder.hull);
}

/** Removes the block and gives back its geometry, material and hull. */
export function releasePlaceholder(ctx: PlaceholderContext, placeholder: Placeholder): void {
  ctx.hulls.remove(placeholder.hull);
  placeholder.mesh.removeFromParent();
  ctx.geometries.release(placeholder.mesh.geometry);
  ctx.materials.release(placeholder.mesh.material);
}
