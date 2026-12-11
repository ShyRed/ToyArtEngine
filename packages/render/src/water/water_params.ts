/**
 * The numbers of the toon water surface (REN-17, M13 contract §10.1) and CPU references of its
 * shader math, three-free so tests check them:
 *
 * - a camera-following sea snaps to the {@link WATER_FOLLOW_SNAP_M} grid under the camera (World
 *   Positions, so the grid never depends on the Floating Origin);
 * - the grid mesh has {@link waterGridSegments} cells per side;
 * - vertex waves are two crossing sines whose phases are periodic on the 1024 m tile
 *   ({@link waveOffset});
 * - colour bands by water depth ({@link depthBand}); foam below `foamWidth`;
 * - the sky Fresnel reflection only on the `high` Quality Preset with `reflections: "auto"`.
 *
 * @module
 */

import { FLOATING_ORIGIN_TILE_M } from "@toyart/core";
import type { QualityLevel } from "../quality.ts";

/** A camera-following water surface snaps to multiples of this, m (§10.1). */
export const WATER_FOLLOW_SNAP_M = 64;

/** Most cells per side of a water grid (TUNED: 256² cells, 66k vertices for a 896 m sea). */
export const MAX_WATER_SEGMENTS = 256;

/** Grid cell size the waves want, m (TUNED). */
export const WATER_CELL_M = 2;

/** Opacity of the shallowest and the deepest band (TUNED). */
export const WATER_OPACITY: { readonly shallow: number; readonly deep: number } =
  /* @__PURE__ */ Object.freeze({
    shallow: 0.55,
    deep: 0.92,
  });

/** Strength of the sky Fresnel reflection on `high` (TUNED). */
export const WATER_REFLECTION_STRENGTH = 0.55;

/** Strength of the toon rim (TUNED): the foam colour at grazing angles. */
export const WATER_RIM_STRENGTH = 0.18;

/** Speed of the foam lines' drift toward the shore, cycles per second (TUNED). */
export const FOAM_LINE_SPEED = 0.35;

/** The snapped centre coordinate of a camera-following surface (a World Position axis). */
export function snapToWaterGrid(value: number): number {
  return Math.round(value / WATER_FOLLOW_SNAP_M) * WATER_FOLLOW_SNAP_M;
}

/**
 * Most cells per side of one water patch (M23 §6.6, TUNED): a grid with more cells per side is
 * drawn as {@link waterPatchLayout} patches of at most this many, so the renderer's frustum culling
 * leaves the patches out of view undrawn; a grid at `low`'s cap stays one draw.
 */
export const WATER_PATCH_SEGMENTS = 64;

/** How a water grid is cut into patches: patches per side and cells per side of each patch. */
export interface WaterPatchLayout {
  readonly patchesPerSide: number;
  readonly patchSegments: number;
}

/**
 * The patches of a grid of `segments` cells per side: the fewest patches per side of at most
 * {@link WATER_PATCH_SEGMENTS} cells, each with an equal share (rounded up, so the drawn grid has
 * `patchesPerSide × patchSegments` ≥ `segments` cells per side).
 */
export function waterPatchLayout(segments: number): WaterPatchLayout {
  const patchesPerSide = Math.max(1, Math.ceil(segments / WATER_PATCH_SEGMENTS));
  return { patchesPerSide, patchSegments: Math.ceil(segments / patchesPerSide) };
}

/**
 * Most cells per side of a water grid at each Quality (TUNED, M23 §6.5): `low` keeps 64 (an
 * 896 m sea draws 8 k triangles instead of 131 k); the others keep {@link MAX_WATER_SEGMENTS}.
 */
export const WATER_MAX_SEGMENTS_BY_QUALITY: Readonly<Record<QualityLevel, number>> =
  /* @__PURE__ */ Object.freeze({ low: 64, medium: 256, high: 256, ultra: 256 });

/**
 * Grid cells per side for a surface of `size` metres: one per {@link WATER_CELL_M}, from 1 up to
 * the Quality's {@link WATER_MAX_SEGMENTS_BY_QUALITY} (default `high`).
 */
export function waterGridSegments(size: number, level: QualityLevel = "high"): number {
  const most = Math.min(MAX_WATER_SEGMENTS, WATER_MAX_SEGMENTS_BY_QUALITY[level]);
  return Math.min(most, Math.max(1, Math.ceil(size / WATER_CELL_M)));
}

/**
 * The wave height a grid draws (M23 §6.5): the Component's `waveHeight` while a grid cell is at
 * most one wavelength (`size / segments ≤ waveLength`), else 0. A grid coarser than the waves
 * would show them as moving noise, so it stays flat; the colour bands, foam and rim are per pixel
 * and unchanged. (`high` draws an 896 m sea in 3.5 m cells, which keeps its 6 m waves.)
 */
export function drawnWaveHeight(
  water: { readonly size: number; readonly waveHeight: number; readonly waveLength: number },
  segments: number,
): number {
  return water.size / segments <= water.waveLength ? water.waveHeight : 0;
}

/** Whole waves per 1024 m tile for a wavelength (at least 1): waves stay periodic on the tile. */
export function waveCyclesPerTile(waveLength: number): number {
  return Math.max(1, Math.round(FLOATING_ORIGIN_TILE_M / waveLength));
}

/** The wave parameters the vertex stage reads. */
export interface WaveParams {
  readonly waveHeight: number;
  readonly waveLength: number;
  readonly waveSpeed: number;
}

/**
 * The vertical wave offset at render-space (x, z) and Tick time `t` (CPU reference of the vertex
 * stage): `waveHeight · ½ (sin 2π(φx + s) + sin 2π(φz − 0.7 s))`, φ the periodic phases of x
 * and z, `s = t · waveSpeed / waveLength` (cycles).
 */
export function waveOffset(x: number, z: number, t: number, params: WaveParams): number {
  const cycles = waveCyclesPerTile(params.waveLength);
  const tile = FLOATING_ORIGIN_TILE_M;
  const phase = (value: number) => {
    const wrapped = value - Math.floor(value / tile) * tile;
    const p = (wrapped * cycles) / tile;
    return p - Math.floor(p);
  };
  const drift = (t * params.waveSpeed) / params.waveLength;
  return params.waveHeight * 0.5 *
    (Math.sin(2 * Math.PI * (phase(x) + drift)) + Math.sin(2 * Math.PI * (phase(z) - 0.7 * drift)));
}

/** The colour band (0 = shallowest) of a water depth, m (CPU reference of the fragment stage). */
export function depthBand(depth: number, bandDepth: number, bands: number): number {
  return Math.min(bands - 1, Math.max(0, Math.floor(depth / bandDepth)));
}

/** The reflection strength for a Quality level and the Component's `reflections`. */
export function reflectionStrength(level: QualityLevel, reflections: "auto" | "off"): number {
  return reflections === "auto" && level === "high" ? WATER_REFLECTION_STRENGTH : 0;
}
