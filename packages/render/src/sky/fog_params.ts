/**
 * Fog uniforms from the Frame's Style Vector (M03 contract §7.6), plus the CPU mirror of the fog
 * factor. Pure and allocation-free per call.
 *
 * ```text
 * range   = smoothstep(near, far, viewDepth)
 * height  = saturate(heightDensity · exp(−heightFalloff · (worldY − baseHeight)))
 * factor  = saturate(max(range, height)) · maxOpacity
 * ```
 *
 * @module
 */

import {
  channelOffsets,
  createLinearRgb,
  type LinearRgb,
  readLinearRgb,
  saturate,
  smoothstep,
} from "../post/style_vector_reads.ts";

/** Everything the fog node reads per Frame. */
export interface FogParams {
  readonly color: LinearRgb;
  near: number;
  far: number;
  /** 0 = no fog at all (Storybook). */
  maxOpacity: number;
  heightDensity: number;
  heightFalloff: number;
  baseHeight: number;
}

const OFFSETS = channelOffsets({
  color: "fog.color",
  near: "fog.near",
  far: "fog.far",
  maxOpacity: "fog.maxOpacity",
  heightDensity: "fog.heightDensity",
  heightFalloff: "fog.heightFalloff",
  baseHeight: "fog.baseHeight",
});

/** Fresh parameters with fog off (setup only). */
export function createFogParams(): FogParams {
  return {
    color: createLinearRgb(1, 1, 1),
    near: 100,
    far: 200,
    maxOpacity: 0,
    heightDensity: 0,
    heightFalloff: 1,
    baseHeight: 0,
  };
}

/** Fills `out` from the Frame's Style Vector. Allocation-free. */
export function fogParamsFromVector(vector: Readonly<Float64Array>, out: FogParams): FogParams {
  readLinearRgb(vector, OFFSETS.color, out.color);
  out.near = vector[OFFSETS.near];
  // Keeps the range smoothstep finite when a blend makes near and far meet.
  out.far = Math.max(vector[OFFSETS.far], out.near + 1e-3);
  out.maxOpacity = saturate(vector[OFFSETS.maxOpacity]);
  out.heightDensity = Math.max(vector[OFFSETS.heightDensity], 0);
  out.heightFalloff = vector[OFFSETS.heightFalloff];
  out.baseHeight = vector[OFFSETS.baseHeight];
  return out;
}

/** The fog factor (0 = no fog) at a view depth and world height (CPU mirror of the fog node). */
export function fogFactor(params: Readonly<FogParams>, viewDepth: number, worldY: number): number {
  const range = smoothstep(params.near, params.far, viewDepth);
  const height = saturate(
    params.heightDensity * Math.exp(-params.heightFalloff * (worldY - params.baseHeight)),
  );
  return saturate(Math.max(range, height)) * params.maxOpacity;
}
