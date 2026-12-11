/**
 * Depth of field: tilt-shift and stage in one graph (M03 contract §8.2). Pure: uniforms from the
 * Frame's Style Vector, the fixed blur levels per Quality Preset, the per-pixel radius and its
 * blur-level mix weights (CPU mirrors of the graph), and the render-derived focus (`center`,
 * `focusDepth`, `planeDepth`) with its 4/s smoothing.
 *
 * `gaussianBlur`'s sigma is build-time, so each Quality Preset fixes its blur levels and style only
 * moves mix weights. Depths are positive distances in front of the camera; screen y = 0 is the top.
 *
 * @module
 */

import { damp } from "@toyart/core";
import type { QualitySettings } from "../quality.ts";
import { channelOffsets, readWeight, saturate, smoothstep } from "./style_vector_reads.ts";

/** One fixed blur level of the graph. */
export interface BlurLevel {
  /** Gaussian sigma in texels of the level's render target (build-time). */
  readonly sigma: number;
  /** Resolution scale of the level's render target. */
  readonly resolutionScale: number;
  /** Blur radius in screen pixels the level stands for. */
  readonly radiusPx: number;
}

/**
 * The fixed blur levels of a Quality Preset's DoF (§8.2). Every level blurs the sharp image: the
 * large level at 1/4 resolution with its sigma covers the radius the contract's A → B chain covers
 * (σ 12 px vs √(4² + 12²) ≈ 12.6 px) without an extra full-size copy of level A.
 */
export interface DofLevels {
  readonly kind: QualitySettings["dof"];
  /** high/medium: S, A, B. lite: one level. */
  readonly levels: readonly BlurLevel[];
}

const DOF_LEVELS: Readonly<Record<QualitySettings["dof"], DofLevels>> = /* @__PURE__ */ Object
  .freeze({
    high: Object.freeze({
      kind: "high",
      levels: Object.freeze(
        [
          { sigma: 0.85, resolutionScale: 1, radiusPx: 1.5 },
          { sigma: 2, resolutionScale: 0.5, radiusPx: 4 },
          { sigma: 3, resolutionScale: 0.25, radiusPx: 12 },
        ] as const,
      ),
    }),
    medium: Object.freeze({
      kind: "medium",
      levels: Object.freeze(
        [
          { sigma: 0.85, resolutionScale: 0.5, radiusPx: 1.5 },
          { sigma: 1.5, resolutionScale: 0.5, radiusPx: 3 },
          { sigma: 2, resolutionScale: 0.25, radiusPx: 10 },
        ] as const,
      ),
    }),
    lite: Object.freeze({
      kind: "lite",
      // One 5-tap blur (kernel 3 + 2σ) of a 1/4-res copy; fully mixed in at 8 px.
      levels: Object.freeze(
        [
          { sigma: 1, resolutionScale: 0.25, radiusPx: 8 },
        ] as const,
      ),
    }),
  });

/** The fixed blur levels of a Quality Preset's DoF kind. */
export function dofLevels(kind: QualitySettings["dof"]): DofLevels {
  return DOF_LEVELS[kind];
}

/** Everything the DoF stage reads per Frame. */
export interface DofParams {
  /** w(post.dof.mode=tiltShift). */
  tiltWeight: number;
  /** w(post.dof.mode=stage). */
  stageWeight: number;
  /** w(post.dof.tiltShift.focus=depth). */
  depthFocusWeight: number;
  /** Style tilt-shift center (0..1 from the top), used when there is no target. */
  styleCenter: number;
  band: number;
  falloff: number;
  /** Tilt-shift maximum blur in px at 1080 p. */
  tiltMaxBlurPx: number;
  highlightBoost: number;
  stageStartDepth: number;
  stageFullDepth: number;
  stageMaxBlurPx: number;
  stageForegroundBlurPx: number;
  stageForegroundStart: number;
}

const OFFSETS = channelOffsets({
  tilt: "post.dof.mode=tiltShift",
  stage: "post.dof.mode=stage",
  depthFocus: "post.dof.tiltShift.focus=depth",
  center: "post.dof.tiltShift.center",
  band: "post.dof.tiltShift.band",
  falloff: "post.dof.tiltShift.falloff",
  tiltMaxBlur: "post.dof.tiltShift.maxBlurPx",
  highlightBoost: "post.dof.tiltShift.highlightBoost",
  startDepth: "post.dof.stage.startDepth",
  fullDepth: "post.dof.stage.fullDepth",
  stageMaxBlur: "post.dof.stage.maxBlurPx",
  foregroundBlur: "post.dof.stage.foregroundBlurPx",
  foregroundStart: "post.dof.stage.foregroundStart",
});

/** Fresh parameters with DoF off (setup only). */
export function createDofParams(): DofParams {
  return {
    tiltWeight: 0,
    stageWeight: 0,
    depthFocusWeight: 0,
    styleCenter: 0.5,
    band: 0.15,
    falloff: 0.3,
    tiltMaxBlurPx: 0,
    highlightBoost: 1,
    stageStartDepth: 10,
    stageFullDepth: 50,
    stageMaxBlurPx: 0,
    stageForegroundBlurPx: 0,
    stageForegroundStart: 3,
  };
}

/** Fills `out` from the Frame's Style Vector. Allocation-free. */
export function dofParamsFromVector(vector: Readonly<Float64Array>, out: DofParams): DofParams {
  out.tiltWeight = readWeight(vector, OFFSETS.tilt);
  out.stageWeight = readWeight(vector, OFFSETS.stage);
  out.depthFocusWeight = readWeight(vector, OFFSETS.depthFocus);
  out.styleCenter = vector[OFFSETS.center];
  out.band = vector[OFFSETS.band];
  out.falloff = Math.max(vector[OFFSETS.falloff], 1e-4);
  out.tiltMaxBlurPx = vector[OFFSETS.tiltMaxBlur];
  out.highlightBoost = vector[OFFSETS.highlightBoost];
  out.stageStartDepth = vector[OFFSETS.startDepth];
  // Keeps the stage ramp finite when a blend makes start and full depth meet.
  out.stageFullDepth = Math.max(vector[OFFSETS.fullDepth], out.stageStartDepth + 1e-3);
  out.stageMaxBlurPx = vector[OFFSETS.stageMaxBlur];
  out.stageForegroundBlurPx = vector[OFFSETS.foregroundBlur];
  out.stageForegroundStart = vector[OFFSETS.foregroundStart];
  return out;
}

/** The render-derived focus inputs of a Frame (§8.2). */
export interface DofFocus {
  /** Screen y (0..1 from the top) of the tilt-shift band center. */
  center: number;
  /** View depth of the Used Camera's target (m). */
  focusDepth: number;
  /** View depth of the z = 0 plane at the screen center (side-scroller stage plane, m). */
  planeDepth: number;
  /** False until the first Frame (the first value snaps). */
  initialized: boolean;
}

/** Smoothing rate of the band center and the focus depth (1/s). */
export const FOCUS_SMOOTHING_RATE = 4;
/** The band center stays inside this screen range while it follows a target. */
export const CENTER_RANGE: readonly [number, number] = /* @__PURE__ */ Object.freeze([0.35, 0.65]);

/** Fresh focus state (setup only). */
export function createDofFocus(): DofFocus {
  return { center: 0.5, focusDepth: 10, planeDepth: 10, initialized: false };
}

/**
 * Advances the focus toward this Frame's goals: `targetScreenY` (null without a target: the style
 * center), clamped to [0.35, 0.65]; `targetDepth`; `planeDepth`. Smoothed at 4/s unless `snap`
 * (deterministic captures, the first Frame). Allocation-free.
 */
export function stepDofFocus(
  focus: DofFocus,
  targetScreenY: number | null,
  targetDepth: number,
  planeDepth: number,
  styleCenter: number,
  dt: number,
  snap: boolean,
): DofFocus {
  const goal = targetScreenY === null
    ? styleCenter
    : Math.min(Math.max(targetScreenY, CENTER_RANGE[0]), CENTER_RANGE[1]);
  if (snap || !focus.initialized) {
    focus.center = goal;
    focus.focusDepth = targetDepth;
    focus.initialized = true;
  } else {
    focus.center = damp(focus.center, goal, FOCUS_SMOOTHING_RATE, dt);
    focus.focusDepth = damp(focus.focusDepth, targetDepth, FOCUS_SMOOTHING_RATE, dt);
  }
  focus.planeDepth = planeDepth;
  return focus;
}

/** The tilt-shift mask `mTilt` at screen y (0 = top) and view depth (CPU mirror of the graph). */
export function tiltMask(
  params: Readonly<DofParams>,
  focus: Readonly<DofFocus>,
  screenY: number,
  depth: number,
): number {
  const screen = smoothstep(
    0,
    params.falloff,
    Math.max(Math.abs(screenY - focus.center) - params.band, 0),
  );
  const offset = Math.abs(depth - focus.focusDepth);
  const depthMask = saturate(offset / 6) * (offset >= 1.5 ? 1 : 0);
  return screen + (Math.max(screen, depthMask) - screen) * params.depthFocusWeight;
}

/** The stage blur radius `rStage` in px at 1080 p at a view depth (CPU mirror). */
export function stageRadius(
  params: Readonly<DofParams>,
  focus: Readonly<DofFocus>,
  depth: number,
): number {
  const background = params.stageMaxBlurPx *
    saturate(
      (depth - focus.planeDepth - params.stageStartDepth) /
        (params.stageFullDepth - params.stageStartDepth),
    );
  const foreground = params.stageForegroundBlurPx *
    smoothstep(0, 0.5, focus.planeDepth - params.stageForegroundStart - depth);
  return background + foreground;
}

/** The DoF radius in screen pixels at a pixel (CPU mirror): px at 1080 p × viewportHeight / 1080. */
export function dofRadiusPx(
  params: Readonly<DofParams>,
  focus: Readonly<DofFocus>,
  screenY: number,
  depth: number,
  viewportHeightPx: number,
): number {
  const radius1080 =
    params.tiltWeight * tiltMask(params, focus, screenY, depth) * params.tiltMaxBlurPx +
    params.stageWeight * stageRadius(params, focus, depth);
  return radius1080 * viewportHeightPx / 1080;
}

/** The nested mix factors toward each blur level (same length as the levels). */
export type BlurMix = [number, number, number];

/**
 * The graph's nested mix factors for a radius in screen pixels:
 * `c = mix(mix(mix(sharp, S, t0), A, t1), B, t2)` with `t0 = saturate(r / rS)`,
 * `t1 = saturate((r − rS) / (rA − rS))`, `t2 = saturate((r − rA) / (rB − rA))`. The lite kind uses
 * only `t0 = saturate(r / 8)` (t1 = t2 = 0). Writes `out`.
 */
export function blurLevelMix(radiusPx: number, levels: DofLevels, out: BlurMix): BlurMix {
  const list = levels.levels;
  out[0] = saturate(radiusPx / list[0].radiusPx);
  out[1] = list.length > 1
    ? saturate((radiusPx - list[0].radiusPx) / (list[1].radiusPx - list[0].radiusPx))
    : 0;
  out[2] = list.length > 2
    ? saturate((radiusPx - list[1].radiusPx) / (list[2].radiusPx - list[1].radiusPx))
    : 0;
  return out;
}

/** Highlight boost factor of tilt-shift (CPU mirror): applied where the blurred luminance ≥ 0.9. */
export function highlightBoostFactor(
  params: Readonly<DofParams>,
  mTilt: number,
  blurredLuminance: number,
): number {
  const amount = mTilt * params.tiltWeight * (blurredLuminance >= 0.9 ? 1 : 0);
  return 1 + (params.highlightBoost - 1) * amount;
}
