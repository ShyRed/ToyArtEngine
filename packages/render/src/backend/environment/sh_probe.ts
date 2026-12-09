/**
 * The environment probe (REN-33; M21 contract §5.2, ADR 0124): L2 spherical harmonics of the sky
 * radiance of the resolved style, computed on the CPU every Frame. Pure and allocation-free.
 *
 * The radiance is the analytic sky of `sky_node.ts` in world directions (the screen-space gradient
 * of Storybook is a framing device, not light), with the fog's sky haze (`sky_haze.ts`), plus the
 * sun disc as a small light of solid angle `2π(1 − cos size)`:
 *
 * ```text
 * L(ω)   = mix(worldGradient(ω.y), fogColor, skyHazeWeight(ω.y, skyAmount))
 * c[i]   = Σ_64 L(ω_k) Y_i(ω_k) · 4π/64  +  sunColor · Ω_sun · Y_i(sun)
 * E(n)   = Σ_i Â_l(i) c[i] Y_i(n)        Â = π, 2π/3, π/4 (cosine lobe)
 * ```
 *
 * The 64 directions are a fixed Fibonacci sphere, so the probe is deterministic. Coefficient
 * layout (27 floats): index `i · 3 + channel`, `i` in the order Y00, Y1−1 (y), Y10 (z), Y11 (x),
 * Y2−2 (xy), Y2−1 (yz), Y20 (3z² − 1), Y21 (xz), Y22 (x² − y²), the order three.js uses.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { LinearRgb } from "../../post/style_vector_reads.ts";
import { skyHazeWeight } from "../../sky/sky_haze.ts";
import { type SkyParams, worldGradient } from "../../sky/sky_params.ts";

/** Directions of the fixed quadrature. */
export const SH_PROBE_DIRECTIONS = 64;
/** Coefficients per channel (L2). */
export const SH_COEFFICIENTS = 9;
/** Floats in a probe: 9 coefficients × RGB. */
export const SH_PROBE_FLOATS = 27;

/** What the probe integrates: this Frame's sky and the fog's sky haze. */
export interface ShProbeParams {
  readonly sky: Readonly<SkyParams>;
  readonly fogColor: Readonly<LinearRgb>;
  /** `fog.skyAmount`, 0..1. */
  readonly skyAmount: number;
}

/** Unit directions of the Fibonacci quadrature, xyz interleaved (built once). */
const DIRECTIONS: Float64Array = fibonacciSphere(SH_PROBE_DIRECTIONS);
/** Solid angle per quadrature direction. */
const WEIGHT = (4 * Math.PI) / SH_PROBE_DIRECTIONS;
/** Cosine-lobe convolution per coefficient (band 0, 1, 2). */
/** Scale of the shader coefficients: irradiance → Lambertian radiance (see `shShaderCoefficients`). */
export const SH_SHADER_SCALE = 1 / Math.PI;

const LOBE: Float64Array = Float64Array.of(
  Math.PI,
  (2 * Math.PI) / 3,
  (2 * Math.PI) / 3,
  (2 * Math.PI) / 3,
  Math.PI / 4,
  Math.PI / 4,
  Math.PI / 4,
  Math.PI / 4,
  Math.PI / 4,
);

const basis = new Float64Array(SH_COEFFICIENTS);
const radiance: LinearRgb = { r: 0, g: 0, b: 0 };

/** Integrates the sky of `params` into `out` (27 floats, overwritten). Allocation-free. */
export function shProbe(params: Readonly<ShProbeParams>, out: Float32Array): Float32Array {
  out.fill(0);
  const { sky, fogColor, skyAmount } = params;
  for (let k = 0; k < SH_PROBE_DIRECTIONS; k++) {
    const x = DIRECTIONS[k * 3];
    const y = DIRECTIONS[k * 3 + 1];
    const z = DIRECTIONS[k * 3 + 2];
    worldGradient(sky, y, radiance);
    const haze = skyHazeWeight(y, skyAmount);
    const r = radiance.r + (fogColor.r - radiance.r) * haze;
    const g = radiance.g + (fogColor.g - radiance.g) * haze;
    const b = radiance.b + (fogColor.b - radiance.b) * haze;
    shBasis(x, y, z, basis);
    accumulate(out, r * WEIGHT, g * WEIGHT, b * WEIGHT);
  }
  addSun(sky, out);
  return out;
}

/**
 * Irradiance at unit normal `n` from probe `coefficients` (the cosine-convolved sum; CPU mirror of
 * the material's probe term), into `out`. A constant radiance L gives π·L. Allocation-free.
 */
export function shIrradiance(
  coefficients: Readonly<Float32Array>,
  n: Readonly<Vec3>,
  out: LinearRgb,
): LinearRgb {
  shBasis(n.x, n.y, n.z, basis);
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < SH_COEFFICIENTS; i++) {
    const w = basis[i] * LOBE[i];
    r += coefficients[i * 3] * w;
    g += coefficients[i * 3 + 1] * w;
    b += coefficients[i * 3 + 2] * w;
  }
  out.r = Math.max(r, 0);
  out.g = Math.max(g, 0);
  out.b = Math.max(b, 0);
  return out;
}

/**
 * Writes the coefficients premultiplied for a shader that evaluates the bare polynomial
 * `c0 + c1·y + c2·z + c3·x + c4·xy + c5·yz + c6·(3z² − 1) + c7·xz + c8·(x² − y²)`: each coefficient
 * times its basis constant, its cosine lobe and {@link SH_SHADER_SCALE}, so the polynomial gives
 * `E(n)/π`: the radiance a white Lambertian surface reflects (`environment.intensity` 1 then
 * matches a hemisphere light of intensity 1 under the same sky). `out` holds 27 floats.
 * Allocation-free (the scale is a constant: a fractional call argument would box in V8's mid tier).
 */
export function shShaderCoefficients(
  coefficients: Readonly<Float32Array>,
  out: Float32Array,
): Float32Array {
  for (let i = 0; i < SH_COEFFICIENTS; i++) {
    const w = BASIS_CONSTANTS[i] * LOBE[i] * SH_SHADER_SCALE;
    out[i * 3] = coefficients[i * 3] * w;
    out[i * 3 + 1] = coefficients[i * 3 + 1] * w;
    out[i * 3 + 2] = coefficients[i * 3 + 2] * w;
  }
  return out;
}

/** The real SH basis constants, in coefficient order. */
const BASIS_CONSTANTS: Float64Array = Float64Array.of(
  0.282095,
  0.488603,
  0.488603,
  0.488603,
  1.092548,
  1.092548,
  0.315392,
  1.092548,
  0.546274,
);

/** The 9 real L2 basis values at a unit direction, into `out`. */
function shBasis(x: number, y: number, z: number, out: Float64Array): void {
  out[0] = BASIS_CONSTANTS[0];
  out[1] = BASIS_CONSTANTS[1] * y;
  out[2] = BASIS_CONSTANTS[2] * z;
  out[3] = BASIS_CONSTANTS[3] * x;
  out[4] = BASIS_CONSTANTS[4] * x * y;
  out[5] = BASIS_CONSTANTS[5] * y * z;
  out[6] = BASIS_CONSTANTS[6] * (3 * z * z - 1);
  out[7] = BASIS_CONSTANTS[7] * x * z;
  out[8] = BASIS_CONSTANTS[8] * (x * x - y * y);
}

/** Adds `basis × (r, g, b)` to every coefficient. */
function accumulate(out: Float32Array, r: number, g: number, b: number): void {
  for (let i = 0; i < SH_COEFFICIENTS; i++) {
    out[i * 3] += basis[i] * r;
    out[i * 3 + 1] += basis[i] * g;
    out[i * 3 + 2] += basis[i] * b;
  }
}

/** The sun disc as a small light: its colour × its solid angle at the sun direction. */
function addSun(sky: Readonly<SkyParams>, out: Float32Array): void {
  const color = sky.sunColor;
  if (color.r <= 0 && color.g <= 0 && color.b <= 0) return;
  const cosSize = (sky.sunCosOuter + sky.sunCosInner) / 2;
  const solidAngle = 2 * Math.PI * (1 - Math.min(Math.max(cosSize, -1), 1));
  const sun = sky.sunDirection;
  shBasis(sun.x, sun.y, sun.z, basis);
  accumulate(out, color.r * solidAngle, color.g * solidAngle, color.b * solidAngle);
}

/** `count` unit directions spread evenly over the sphere (golden-angle spiral). */
function fibonacciSphere(count: number): Float64Array {
  const out = new Float64Array(count * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let k = 0; k < count; k++) {
    const y = 1 - (2 * (k + 0.5)) / count;
    const ring = Math.sqrt(1 - y * y);
    const angle = golden * k;
    out[k * 3] = Math.cos(angle) * ring;
    out[k * 3 + 1] = y;
    out[k * 3 + 2] = Math.sin(angle) * ring;
  }
  return out;
}
