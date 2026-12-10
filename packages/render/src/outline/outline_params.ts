/**
 * Outline hull math (REN-09, M03 contract §7.1): screen width, color and per-role opacity. Pure and
 * allocation-free. The hull graph applies {@link outlineWidthPx} on the GPU with the same formula;
 * the hull color and opacity are computed here on the CPU and written to each hull material's
 * uniforms every Frame (from the interpolated Style Vector and the toy material's base color).
 *
 * @module
 */

import type { ReadabilityRole } from "../components/readability.ts";

/** The vertical resolution `outline.widthPx` is authored at (principles.md §7). */
export const OUTLINE_REFERENCE_HEIGHT = 1080;
/** Outlines never get thinner than one pixel (TUNED, §7.1). */
export const OUTLINE_MIN_WIDTH_PX = 1;
/** Outlines are never black (art-style checklist item 4). */
export const OUTLINE_MIN_LIGHTNESS = 0.22;
/** Below this chroma a base color counts as gray and gets the outline chroma `0.02 × chroma`. */
export const OUTLINE_GRAY_CHROMA = 0.01;
/** Hulls whose opacity is below this collapse their extrusion and discard their fragments. */
export const OUTLINE_MIN_OPACITY = 0.001;

/** The `outline.targets` member of each role. */
export type OutlineTargetName =
  | "characters"
  | "interactive"
  | "collectibles"
  | "hazards"
  | "environment";

/** Role → `outline.targets` member (§7.1). */
export const OUTLINE_TARGET_OF_ROLE: Readonly<Record<ReadabilityRole, OutlineTargetName>> = Object
  .freeze({
    environment: "environment",
    character: "characters",
    player: "characters",
    interactive: "interactive",
    collectible: "collectibles",
    hazard: "hazards",
  });

/** Roles that get hulls when `qualitySettings().outlineRoles` is "all" (every gameplay role). */
export const HULL_ROLES_ALL: readonly ReadabilityRole[] = /* @__PURE__ */ Object.freeze([
  "character",
  "player",
  "interactive",
  "collectible",
  "hazard",
]);
/** Roles that get hulls on `low` (`outlineRoles: "limited"`). */
export const HULL_ROLES_LIMITED: readonly ReadabilityRole[] = /* @__PURE__ */ Object.freeze([
  "player",
  "collectible",
  "hazard",
]);

/** The hull roles of a Quality Preset's `outlineRoles`. */
export function hullRolesFor(outlineRoles: "limited" | "all"): readonly ReadabilityRole[] {
  return outlineRoles === "all" ? HULL_ROLES_ALL : HULL_ROLES_LIMITED;
}

/** Hull width in pixels for a viewport height: `max(widthPx · height / 1080, 1)`. */
export function outlineWidthPx(widthPx: number, viewportHeight: number): number {
  return Math.max((widthPx * viewportHeight) / OUTLINE_REFERENCE_HEIGHT, OUTLINE_MIN_WIDTH_PX);
}

/** The outline style values the color needs (from `outline.*`). */
export interface OutlineColorParams {
  readonly darken: number;
  readonly chroma: number;
  readonly hueDeg: number;
  readonly huePull: number;
}

/** Shortest signed angle from `from` to `to`, degrees in (-180, 180]. */
export function shortestAngleDeg(from: number, to: number): number {
  let delta = (to - from) % 360;
  if (delta > 180) delta -= 360;
  if (delta <= -180) delta += 360;
  return delta;
}

/**
 * The outline color of a base color, both OKLab: reads `base[0..2]`, writes `out[0..2]`:
 * L × darken (at least 0.22), C × chroma, hue moved `huePull` of the shortest path toward `hueDeg`.
 * A near-gray base (C < 0.01) gets chroma `0.02 × chroma` at hue `hueDeg`. Colors travel in
 * arrays (no double arguments), so per-Frame calls allocate nothing.
 */
export function outlineColorOklab(
  base: Readonly<ArrayLike<number>>,
  params: OutlineColorParams,
  out: Float64Array | number[],
): void {
  const lightness = base[0];
  const a = base[1];
  const b = base[2];
  const baseChroma = Math.sqrt(a * a + b * b);
  let chroma: number;
  let hueDeg: number;
  if (baseChroma < OUTLINE_GRAY_CHROMA) {
    chroma = 0.02 * params.chroma;
    hueDeg = params.hueDeg;
  } else {
    chroma = baseChroma * params.chroma;
    const baseHue = (Math.atan2(b, a) * 180) / Math.PI;
    hueDeg = baseHue + params.huePull * shortestAngleDeg(baseHue, params.hueDeg);
  }
  const hue = (hueDeg * Math.PI) / 180;
  out[0] = Math.max(lightness * params.darken, OUTLINE_MIN_LIGHTNESS);
  out[1] = chroma * Math.cos(hue);
  out[2] = chroma * Math.sin(hue);
}

/** The weights and opacities the hull opacity needs (from `outline.*` channels). */
export interface OutlineOpacityParams {
  /** w(outline.enabled). */
  readonly enabled: number;
  /** w(outline.targets=<member>) for the role's member. */
  readonly targetWeight: number;
  readonly opacity: number;
  readonly playerOpacity: number;
}

/**
 * `(role === "player" ? playerOpacity : opacity) × w(enabled) × w(target)`; with
 * `styleOverride.outline: "always"` both weights count as 1.
 */
export function outlineOpacity(
  role: ReadabilityRole,
  params: OutlineOpacityParams,
  always: boolean,
): number {
  const base = role === "player" ? params.playerOpacity : params.opacity;
  return always ? base : base * params.enabled * params.targetWeight;
}

/**
 * The gameplay outline roles of M18 §13.5 (`characters`, `interactive`, `collectibles`, `hazards`:
 * every role but `environment`): `renderer.accessibility.outlineScale` and `outlineOpacityFloor`
 * apply to their hulls only.
 */
export function isGameplayOutlineRole(role: ReadabilityRole): boolean {
  return OUTLINE_TARGET_OF_ROLE[role] !== "environment";
}

/** Range of `renderer.accessibility.outlineScale` (M18 §13.1; high contrast 2). */
export const OUTLINE_SCALE_RANGE: readonly [number, number] = /* @__PURE__ */ Object.freeze([
  1,
  3,
]) as never;

/**
 * The gameplay outline knobs as hulls apply them (M18 §13.5): `outlineScale` clamped to 1..3 and
 * `outlineOpacityFloor` to 0..1 (NaN: the defaults 1 and 0). Writes `out[0]` scale, `out[1]` floor
 * (an array, not a returned double: allocation-free per Frame).
 */
export function clampOutlineAccessibility(
  knobs: { readonly outlineScale: number; readonly outlineOpacityFloor: number },
  out: Float64Array,
): void {
  const scale = knobs.outlineScale;
  const floor = knobs.outlineOpacityFloor;
  out[0] = scale >= OUTLINE_SCALE_RANGE[0]
    ? Math.min(scale, OUTLINE_SCALE_RANGE[1])
    : OUTLINE_SCALE_RANGE[0];
  out[1] = floor > 0 ? Math.min(floor, 1) : 0;
}

/** Strength of the screen-space edge ink at full weight (§7.2). */
export const EDGE_INK_STRENGTH = 0.3;

/** The edge pass weight: `0.3 · w(outline.enabled) · w(outline.targets=environment)` (§7.2). */
export function edgeInkWeight(enabled: number, environmentTarget: number): number {
  return EDGE_INK_STRENGTH * enabled * environmentTarget;
}
