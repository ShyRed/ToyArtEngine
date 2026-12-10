/**
 * Outline hulls of skinned glTF primitives (REN-28, M04 §12.5, recipe (c) of §0.1): a plain `Mesh`
 * hull would not follow the bones, and a `SkinnedMesh` hull extruded along an unskinned normal
 * cracks under a 90° head turn. So the hull of a skinned primitive is
 *
 * - a `SkinnedMesh` bound to the source's skeleton and bind matrix, sharing the source's
 *   `morphTargetInfluences` array and dictionary (a squash or blink deforms the outline too);
 * - drawn with a hull geometry that shares `position`, `skinIndex`, `skinWeight`, the index, the
 *   (de-interleaved, §12.2) morph attributes and `morphTargetsRelative`, and whose own `normal` is
 *   the smoothed `outlineNormal`, so the hull material's `normalLocal` is the skinned smooth normal.
 *
 * One hull geometry per source geometry (cached), so every instance of an Asset shares it.
 *
 * @module
 */

import { OUTLINE_NORMAL_ATTRIBUTE } from "./smooth_normals.ts";
import type { Material, ThreeModule } from "../three_types.ts";
import { type ModelGeometry, type SkinnedMesh, skinningThree } from "../three_types_skinning.ts";
import { tagRenderPass } from "../passes/render_pass_tags.ts";

/** The attributes a skinned hull geometry shares with its source. */
const SHARED_ATTRIBUTES = ["position", "skinIndex", "skinWeight"] as const;

const hullGeometries = new WeakMap<ModelGeometry, ModelGeometry>();

/** The hull geometry of a skinned source geometry (created once, then shared). */
export function skinnedHullGeometry(three: ThreeModule, source: ModelGeometry): ModelGeometry {
  const cached = hullGeometries.get(source);
  if (cached !== undefined) return cached;
  const geometry = new three.BufferGeometry() as unknown as ModelGeometry;
  for (const name of SHARED_ATTRIBUTES) {
    if (source.hasAttribute(name)) geometry.setAttribute(name, source.getAttribute(name));
  }
  geometry.setAttribute("normal", source.getAttribute(OUTLINE_NORMAL_ATTRIBUTE));
  for (const [name, list] of Object.entries(source.morphAttributes)) {
    geometry.morphAttributes[name] = list;
  }
  geometry.morphTargetsRelative = source.morphTargetsRelative;
  geometry.setIndex(source.index);
  hullGeometries.set(source, geometry);
  return geometry;
}

/** A hull `SkinnedMesh` for a skinned primitive (add it as a child of the source). */
export function createSkinnedHull(
  three: ThreeModule,
  source: SkinnedMesh,
  material: Material,
): SkinnedMesh {
  const hull = new (skinningThree(three).SkinnedMesh)(
    skinnedHullGeometry(three, source.geometry),
    material,
  );
  hull.bind(source.skeleton, source.bindMatrix);
  hull.morphTargetInfluences = source.morphTargetInfluences;
  hull.morphTargetDictionary = source.morphTargetDictionary;
  hull.frustumCulled = source.frustumCulled;
  hull.castShadow = false;
  hull.receiveShadow = false;
  tagRenderPass(hull, "outline"); // M24 §4.2
  return hull;
}
