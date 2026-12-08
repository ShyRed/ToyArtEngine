/**
 * The mesh detail term of the toy material (M21 contract §10, PROC-34): reads the `toyDetail`
 * attribute (ao, curvature, wear) for cavity darkening (× `shadows.aoStrength`, tinted `aoTint`,
 * floored), a soft edge highlight from curvature (`shading.edgeHighlight`) and a lighter, less
 * glossy wear band (`materials[family].wear`).
 *
 * - Implementation note (Seed): the seam. It returns no contribution (every member null) and does
 *   not read `toyDetail` yet, so the graphs are unchanged until stream S lands the term. Every
 *   non-instanced toy geometry already carries the attribute (neutral `(1, 0, 0, 0)` outside
 *   generated meshes); instanced generated draws do not (`INSTANCED_OMITTED_ATTRIBUTES`).
 *
 * @module
 */

import type { TslNode } from "../three_types.ts";
import type { MaterialTermContext } from "./material_terms.ts";

/** The mesh detail's contribution to the toy graph; null = none. */
export interface DetailTerm {
  /** Added to the OKLab lightness of the base color (cavity, edge highlight, wear). */
  readonly lightness: TslNode | null;
  /** Added to the material roughness (wear). */
  readonly roughness: TslNode | null;
}

/** The neutral detail term: no contribution. */
export const NEUTRAL_DETAIL_TERM: DetailTerm = Object.freeze({ lightness: null, roughness: null });

/** The mesh detail term of one toy graph. */
export function detailTerm(_context: MaterialTermContext): DetailTerm {
  return NEUTRAL_DETAIL_TERM;
}
