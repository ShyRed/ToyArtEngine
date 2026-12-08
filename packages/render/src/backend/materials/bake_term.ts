/**
 * The Texture Bake term of the toy material (M21 contract §11.2, PROC-33): the pattern-scale bake
 * of the Material Family (or of the mesh part) sampled in world-metre uv and applied as an OKLab
 * lightness change, a normal perturbation and a roughness change, each × its style strength.
 *
 * - Implementation note (Seed): the seam. It returns no contribution (every member null), so the
 *   graphs are unchanged until the bake runner and sampling land (stream S). A null member never
 *   adds a node; a bake that lands MUST keep one graph per GraphKey (bakes vary by texture and
 *   uniform, invariant I2).
 *
 * @module
 */

import type { TslNode } from "../three_types.ts";
import type { MaterialTermContext } from "./material_terms.ts";

/** A bake's contribution to the toy graph; null = none. */
export interface BakeTerm {
  /** Added to the OKLab lightness of the base color. */
  readonly albedoL: TslNode | null;
  /** A perturbed normal (view space); null keeps the detail recipe's normal. */
  readonly normal: TslNode | null;
  /** Added to the material roughness. */
  readonly roughness: TslNode | null;
}

/** The neutral bake term: no contribution. */
export const NEUTRAL_BAKE_TERM: BakeTerm = Object.freeze({
  albedoL: null,
  normal: null,
  roughness: null,
});

/** The bake term of one toy graph. */
export function bakeTerm(_context: MaterialTermContext): BakeTerm {
  return NEUTRAL_BAKE_TERM;
}
