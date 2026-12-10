/**
 * The mesh detail term of the toy material (M21 contract §10, PROC-34): reads the `toyDetail`
 * attribute (ao, curvature, wear) for cavity darkening (× `shadows.aoStrength`, floored), a soft
 * edge highlight from curvature (`shading.edgeHighlight`) and a lighter, less glossy wear band
 * (`materials[family].wear`).
 *
 * It is the generated kind's only edge highlight: the toy graph leaves its screen-space highlight
 * out there ({@link edgeHighlightSource}), so a generated edge takes `shading.edgeHighlight`
 * (art style: +0.04 L) once, not twice.
 *
 * Only the `generated` kind reads it: generated meshes are the ones with computed detail; every
 * other geometry carries the neutral `(1, 0, 0, 0)` or (primitives, tufts, particles, instanced
 * generated draws) no attribute at all, and a missing attribute would read as a closed cavity.
 *
 * @module
 */

import type { TslNode } from "../three_types.ts";
import type { MaterialTermContext } from "./material_terms.ts";
import { TOY_DETAIL_ATTRIBUTE } from "./toy_attributes.ts";

/**
 * Where a graph kind's painted edge highlight comes from: `meshDetail` reads the per-vertex
 * curvature of `toyDetail` (the `generated` kind, whose meshes carry computed detail);
 * `screenSpace` derives curvature from screen-space derivatives (every other kind). Exactly one
 * source per pixel.
 */
export type EdgeHighlightSource = "meshDetail" | "screenSpace";

/** The one edge highlight source of a toy graph kind (see {@link EdgeHighlightSource}). */
export function edgeHighlightSource(kind: string): EdgeHighlightSource {
  return kind === "generated" ? "meshDetail" : "screenSpace";
}

/** The mesh detail's contribution to the toy graph; null = none. */
export interface DetailTerm {
  /** Added to the OKLab lightness of the base color (cavity, edge highlight, wear). */
  readonly lightness: TslNode | null;
  /** Added to the material roughness (wear). */
  readonly roughness: TslNode | null;
}

/** The neutral detail term: no contribution. */
export const NEUTRAL_DETAIL_TERM: DetailTerm = /* @__PURE__ */ Object.freeze({
  lightness: null,
  roughness: null,
});

/** OKLab lightness a fully occluded vertex loses at `aoStrength` 1 (TUNED). */
export const DETAIL_AO_L = 0.22;
/** The most lightness cavity darkening may take (the floor, TUNED). */
export const DETAIL_AO_FLOOR_L = 0.16;
/** Curvature (tanh-scaled, `mesh_curvature.ts`) where the edge highlight starts and is full. */
export const DETAIL_EDGE_CURVATURE: readonly [number, number] = [0.15, 0.6];
/** OKLab lightness of a full wear band at `wear` 1 (TUNED). */
export const DETAIL_WEAR_L = 0.1;
/** Roughness a full wear band adds at `wear` 1 (TUNED). */
export const DETAIL_WEAR_ROUGHNESS = 0.2;

/** The mesh detail term of one toy graph. */
export function detailTerm(context: MaterialTermContext): DetailTerm {
  const { key, material: m, shared, tsl } = context;
  if (edgeHighlightSource(key.kind) !== "meshDetail") return NEUTRAL_DETAIL_TERM;
  const detail = tsl.attribute(TOY_DETAIL_ATTRIBUTE, "vec4");
  const cavity = detail.x.oneMinus().mul(m.meshAoStrength).mul(DETAIL_AO_L)
    .min(DETAIL_AO_FLOOR_L);
  const [edgeLow, edgeHigh] = DETAIL_EDGE_CURVATURE;
  const edge = shared.edgeHighlight.mul(tsl.smoothstep(edgeLow, edgeHigh, detail.y));
  const wear = detail.z.mul(m.wear);
  return {
    lightness: edge.add(wear.mul(DETAIL_WEAR_L)).sub(cavity),
    roughness: wear.mul(DETAIL_WEAR_ROUGHNESS),
  };
}
