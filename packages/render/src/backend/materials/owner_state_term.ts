/**
 * The per-instance Owner Batch state of `generatedInstanced` draws (PERF-15; M23 contract §4.4,
 * ADR 0142): the instance attribute `ownerState` = (fade, hidden).
 *
 * - **Fade** (`x`, 0 … 1, the card's share): the fragment mask of `generatedInstanced` keeps a
 *   pixel when its 4 × 4 Bayer dither is at least the fade (`impostorMeshCovers`), read per
 *   instance instead of the per-object uniform the `generated` kind keeps
 *   (`impostor_fade_term.ts`).
 * - **Hidden** (`y` ≥ {@link OWNER_HIDDEN_MIN}): the vertex stage collapses the instance onto its
 *   origin (`generated_vertex.ts`), so its triangles have no area: no fragments in the scene pass
 *   and none in any shadow map, which draws through the same `positionNode`. A hull material built
 *   for such a geometry moves the hidden instance out of the clip volume ({@link hiddenClip}).
 *
 * Every `generatedInstanced` geometry carries the attribute (zeros outside Owner Batches), so a
 * fade or a hide is an attribute write and never builds a pipeline (M23 I2).
 *
 * @module
 */

import { OWNER_STATE_ATTRIBUTE } from "../generated/generated_attributes.ts";
import type { Tsl, TslNode } from "../three_types.ts";

export { OWNER_STATE_ATTRIBUTE, OWNER_STATE_FLOATS } from "../generated/generated_attributes.ts";

/** `ownerState.y` from which an instance is hidden. */
export const OWNER_HIDDEN_MIN = 0.5;

/** The CPU reference of the hidden test: true when `ownerState.y` hides the instance. */
export function ownerStateHidden(hidden: number): boolean {
  return hidden >= OWNER_HIDDEN_MIN;
}

/** The `ownerState` attribute node (vec3: fade, hidden, sway phase). */
export function ownerStateNode(tsl: Tsl): TslNode {
  return tsl.attribute(OWNER_STATE_ATTRIBUTE, "vec3");
}

/** The instance's sway phase in [0, 1) (`ownerState.z`, M11's `instancePhase`). */
export function ownerPhaseNode(tsl: Tsl): TslNode {
  return ownerStateNode(tsl).z;
}

/** The instance's fade (the card's share) as a node; read in the fragment stage it is a varying. */
export function ownerFadeNode(tsl: Tsl): TslNode {
  return ownerStateNode(tsl).x;
}

/** 1 for a shown instance, 0 for a hidden one (`ownerState.y` ≥ {@link OWNER_HIDDEN_MIN}). */
export function ownerShownNode(tsl: Tsl): TslNode {
  return tsl.float(1).sub(tsl.step(OWNER_HIDDEN_MIN, ownerStateNode(tsl).y));
}

/**
 * `position` of a shown instance, `origin` of a hidden one: a hidden instance collapses onto one
 * point, so none of its triangles rasterizes (scene pass and shadow maps alike).
 */
export function collapseHidden(tsl: Tsl, position: TslNode, origin: TslNode): TslNode {
  return origin.add(position.sub(origin).mul(ownerShownNode(tsl)));
}

/**
 * A clip-space position that keeps a shown instance and moves every vertex of a hidden one to one
 * point outside the clip volume, for vertex stages that write clip space themselves (the outline
 * hull material, M23 §4.4).
 */
export function hiddenClip(tsl: Tsl, clip: TslNode): TslNode {
  const hidden = ownerStateNode(tsl).y.greaterThanEqual(OWNER_HIDDEN_MIN);
  return tsl.select(hidden, tsl.vec4(2, 2, 2, 1), clip);
}
