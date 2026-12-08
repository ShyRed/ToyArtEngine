/**
 * The environment light term of the toy material (M21 contract §5, REN-33): the diffuse SH probe
 * (× `lighting.environment.intensity`) and the glossy environment-map reflection (×
 * `lighting.environment.reflection` × the family's `specularWeight`), both scaled by
 * `renderer.environment.weight`.
 *
 * - Implementation note (Seed): the seam. It returns no contribution (every member null), so the
 *   graphs are unchanged until stream L lands the environment map, the probe and this term.
 *
 * @module
 */

import type { TslNode } from "../three_types.ts";
import type { MaterialTermContext } from "./material_terms.ts";

/** The environment light's contribution to the toy graph; null = none. */
export interface EnvironmentTerm {
  /** Linear diffuse irradiance multiplied into the base color and added. */
  readonly diffuse: TslNode | null;
  /** Linear reflected radiance, added to the lit color. */
  readonly reflection: TslNode | null;
}

/** The neutral environment term: no contribution. */
export const NEUTRAL_ENVIRONMENT_TERM: EnvironmentTerm = Object.freeze({
  diffuse: null,
  reflection: null,
});

/** The environment term of one toy graph. */
export function environmentTerm(_context: MaterialTermContext): EnvironmentTerm {
  return NEUTRAL_ENVIRONMENT_TERM;
}
