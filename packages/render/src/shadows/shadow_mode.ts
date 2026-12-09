/**
 * Shadow mode selection (REN-36; M21 contract §8.1): how many shadow maps the key light renders,
 * with which filter and at which size, from the Quality Preset, the camera rig class and the
 * backend. Pure and three-free; the backend applies the result at start, on a Quality switch and on
 * a Level load whose rig class differs (inside the warm-up exemption), never mid-play.
 *
 * - `shadowMapSize` 0 → 0 maps (blob and contact shadows only).
 * - Rigs `follow`, `orbit` (the third-person follow variant), `free` and any camera of an Open
 *   World Level → {@link SHADOW_CASCADES} cascades when `shadowCascades` is 2.
 * - Rigs `threeQuarter` and `sideScroller` → 1 fitted map (the M03 fit, `shadow_fit.ts`).
 * - The filter is PCSS where the Quality Preset asks for it (`ultra`), PCF elsewhere.
 *
 * Also the bias defaults (§8.1): `normalBias` 0.6 × the texel world size, `bias` −0.0002, one value
 * per map or cascade.
 *
 * @module
 */

import type { CameraRigName } from "../camera/rig_defaults.ts";
import type { QualitySettings } from "../quality.ts";

/** The rig class a shadow mode depends on: a resolved Camera Rig, or any rig of an Open World. */
export type ShadowRig = CameraRigName | "openWorld";

/** The key light's shadow setup (see the module doc). */
export interface ShadowMode {
  /** 0: no shadow map; 1: one fitted map; 2: two cascades. */
  readonly maps: 0 | 1 | 2;
  readonly filter: "pcf" | "pcss";
  /** Shadow map size in texels (per cascade); 0 when `maps` is 0. */
  readonly size: number;
}

/** Cascades of the cascaded mode (§8.1). */
export const SHADOW_CASCADES = 2;
/** Blend of uniform and logarithmic cascade splits (0 uniform, 1 logarithmic; TUNED). */
export const CASCADE_SPLIT_LAMBDA = 0.6;
/** Far end of the cascaded range, metres from the camera (TUNED). */
export const SHADOW_FAR_M = 80;
/** Blend band between two cascades, as a fraction of the nearer cascade's depth range. */
export const CASCADE_BLEND_BAND = 0.1;
/** Depth bias of every shadow map and cascade (TUNED for bevelled geometry, §8.1). */
export const SHADOW_DEPTH_BIAS = -0.0002;
/** Normal bias in texel world sizes (TUNED, §8.1). */
export const SHADOW_NORMAL_BIAS_TEXELS = 0.6;
/** PCSS blocker search taps (§8.1). */
export const PCSS_BLOCKER_SAMPLES = 12;
/** PCSS filter taps (§8.1). */
export const PCSS_FILTER_SAMPLES = 16;
/** PCSS light size in texels per `lighting.shadows.softnessTexels` (§8.1, TUNED). */
export const PCSS_LIGHT_SIZE_PER_SOFTNESS = 0.5;

/** Rigs that get cascades on Quality Presets with `shadowCascades` 2. */
const CASCADED_RIGS: ReadonlySet<ShadowRig> = new Set<ShadowRig>([
  "follow",
  "orbit",
  "free",
  "openWorld",
]);

/**
 * The shadow mode of a Quality Preset for a rig class on a backend. `backend` is part of the
 * signature for a backend gap (none today: cascades and PCSS build on WebGPU and WebGL2 alike).
 */
export function shadowMode(
  quality: Pick<QualitySettings, "shadowMapSize" | "shadowCascades" | "shadowFilter">,
  rig: ShadowRig,
  _backend: "webgpu" | "webgl2",
): ShadowMode {
  const size = quality.shadowMapSize;
  if (size <= 0) return { maps: 0, filter: "pcf", size: 0 };
  const cascaded = quality.shadowCascades >= SHADOW_CASCADES && CASCADED_RIGS.has(rig);
  return { maps: cascaded ? 2 : 1, filter: quality.shadowFilter, size };
}

/** True when two modes need the same shadow nodes (no rebuild between them). */
export function sameShadowMode(a: Readonly<ShadowMode>, b: Readonly<ShadowMode>): boolean {
  return a.maps === b.maps && a.filter === b.filter && a.size === b.size;
}

/** The rig class of a resolved rig: any rig of an Open World Level counts as `openWorld`. */
export function shadowRigOf(rig: CameraRigName, openWorld: boolean): ShadowRig {
  return openWorld ? "openWorld" : rig;
}

/**
 * Cascade split distances (metres) over `[near, far]`: the practical split scheme, a blend of
 * uniform and logarithmic splits by {@link CASCADE_SPLIT_LAMBDA}. Writes `count` fractions of
 * `far` (the last is 1) into `out` and returns it.
 */
export function cascadeSplits(
  count: number,
  near: number,
  far: number,
  out: number[],
  lambda = CASCADE_SPLIT_LAMBDA,
): number[] {
  out.length = 0;
  const safeNear = Math.max(near, 1e-3);
  for (let index = 1; index < count; index++) {
    const t = index / count;
    const uniform = safeNear + (far - safeNear) * t;
    const logarithmic = safeNear * (far / safeNear) ** t;
    out.push((uniform + (logarithmic - uniform) * lambda) / far);
  }
  out.push(1);
  return out;
}

/**
 * The normal bias of a map that covers `widthM` metres with `mapSize` texels: 0.6 texel world
 * sizes (§8.1). 0 without a map.
 */
export function shadowNormalBias(widthM: number, mapSize: number): number {
  return mapSize > 0 ? (SHADOW_NORMAL_BIAS_TEXELS * widthM) / mapSize : 0;
}

/** PCSS light size in texels from `lighting.shadows.softnessTexels` (§8.1). */
export function pcssLightSizeTexels(softnessTexels: number): number {
  return Math.max(softnessTexels, 0) * PCSS_LIGHT_SIZE_PER_SOFTNESS;
}
