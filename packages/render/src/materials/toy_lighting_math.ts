/**
 * The toy lighting model (M03 contract §6.3) as plain scalar math: the CPU reference of what the
 * TSL graph in `backend/materials/toy_lighting_model.ts` computes per pixel. Pure; used by tests and
 * tools to check the art-style rules (specular follows `specularWeight`, rim limits, edge highlight
 * only on convex edges) without a GPU.
 *
 * Every function mirrors one line of the §6.3 text block; names follow it.
 *
 * @module
 */

/** GLSL smoothstep (edges may be equal: the result is then a step at `low`). */
export function smoothstep(low: number, high: number, x: number): number {
  if (high === low) return x < low ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

function saturate(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smallest band and specular softness the graph uses (the uniform floor). */
export const MIN_SOFTNESS = 1e-4;

/** `saturate((N·L + wrap) / (1 + wrap))`. */
export function wrapDiffuse(nDotL: number, wrap: number): number {
  return saturate((nDotL + wrap) / (1 + wrap));
}

/** The fixed 4-threshold, 5-value toon ramp (unused thresholds padded with 1). */
export function bandRamp(
  x: number,
  thresholds: readonly number[],
  values: readonly number[],
  softness: number,
): number {
  const s = Math.max(softness, MIN_SOFTNESS);
  let ramp = values[0];
  for (let index = 0; index < 4; index++) {
    ramp = mix(
      ramp,
      values[index + 1],
      smoothstep(thresholds[index] - s, thresholds[index] + s, x),
    );
  }
  return ramp;
}

/** Inputs of {@link toyDiffuse}. */
export interface DiffuseInputs {
  readonly nDotL: number;
  /** The family's wrap. */
  readonly wrap: number;
  /** `shading.wrap`: the wrap the bands were tuned on. */
  readonly shadingWrap: number;
  readonly toonMix: number;
  readonly thresholds: readonly number[];
  readonly values: readonly number[];
  readonly softness: number;
  /** Key light shadow factor (1 = lit); other lights pass 1. */
  readonly keyShadow: number;
  readonly metalness: number;
}

/** `diffuse = mix(wrapped, bandRamp(bandIn · keyShadow), toonMix) · (1 − 0.5 · metalness)`. */
export function toyDiffuse(input: DiffuseInputs): number {
  const wrapped = wrapDiffuse(input.nDotL, input.wrap);
  const bandIn = wrapDiffuse(input.nDotL, input.shadingWrap);
  const banded = bandRamp(bandIn * input.keyShadow, input.thresholds, input.values, input.softness);
  return mix(wrapped, banded, input.toonMix) * (1 - 0.5 * input.metalness);
}

/** Inputs of {@link toySpecular}. */
export interface SpecularInputs {
  readonly nDotH: number;
  readonly nDotL: number;
  readonly roughness: number;
  readonly clearcoatAmount: number;
  readonly clearcoatRoughness: number;
  readonly toonMix: number;
  readonly threshold: number;
  readonly softness: number;
  readonly intensity: number;
  readonly specularWeight: number;
}

/**
 * The specular term without its color tint: the broad Blinn lobe (soft shading) mixed with the
 * thresholded toon blob by `toonMix`, times intensity and the family's `specularWeight`, on the
 * lit side only (`smoothstep(0, 0.2, N·L)`, unchanged from M01).
 */
export function toySpecular(input: SpecularInputs): number {
  const r = mix(input.roughness, input.clearcoatRoughness, saturate(input.clearcoatAmount));
  const nDotH = saturate(input.nDotH);
  const exponent = 2 / Math.max(r * r, 0.004) - 2;
  const soft = Math.pow(nDotH, exponent) * (1 - r);
  const s = Math.max(input.softness, MIN_SOFTNESS) + 0.1 * input.clearcoatRoughness;
  const toon = smoothstep(input.threshold - s, input.threshold + s, nDotH);
  return mix(soft, toon, input.toonMix) * input.intensity * input.specularWeight *
    smoothstep(0, 0.2, input.nDotL);
}

/** `pow(1 − N·V, 2 + 6 · sheenRoughness) · sheenAmount · wrapped` (before the lightened color). */
export function sheenAmount(
  nDotV: number,
  sheenRoughness: number,
  amount: number,
  wrapped: number,
): number {
  return Math.pow(1 - saturate(nDotV), 2 + 6 * sheenRoughness) * amount * wrapped;
}

/** Inputs of {@link rimAmount}. */
export interface RimInputs {
  readonly nDotV: number;
  readonly power: number;
  readonly intensity: number;
  /** `styleOverride.rimScale` × (`rim.environmentScale` for environment, else 1). */
  readonly rimScale: number;
  readonly maskLow: number;
  readonly maskHigh: number;
  /** N·L of the key light. */
  readonly keyNdotL: number;
}

/** `pow(1 − N·V, power) · intensity · rimScale · smoothstep(maskLow, maskHigh, keyN·L)`. */
export function rimAmount(input: RimInputs): number {
  return Math.pow(1 - saturate(input.nDotV), input.power) * input.intensity * input.rimScale *
    smoothstep(input.maskLow, input.maskHigh, input.keyNdotL);
}

/**
 * `intensity · (1 + amount · sin(2π · t / max(period, 0.001)))`: the emissive pulse at a constant
 * period. The graph reads the phase `t / period` integrated per Tick (`backend/tick_phases.ts`),
 * which equals this while the period does not change.
 */
export function emissiveFactor(
  intensity: number,
  periodS: number,
  amount: number,
  tickTime: number,
): number {
  return intensity * (1 + amount * Math.sin((2 * Math.PI * tickTime) / Math.max(periodS, 0.001)));
}

/**
 * The painted edge highlight: `edgeHighlight · smoothstep(10, 40, curvature)` on convex edges
 * (`convexity > 0`), 0 on concave ones. `curvature` in 1/m.
 */
export function edgeHighlightLightness(
  edgeHighlight: number,
  curvature: number,
  convexity: number,
): number {
  return convexity > 0 ? edgeHighlight * smoothstep(10, 40, curvature) : 0;
}

/** The shadow floor of `finish`: `max(color, litReference · minBrightness)` per channel. */
export function shadowFloor(color: number, litReference: number, minBrightness: number): number {
  return Math.max(color, litReference * minBrightness);
}
