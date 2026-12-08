/**
 * The post pipeline's uniforms (M03 contract §8.1, §8.2, invariant U2): created once per backend,
 * shared by every Quality Preset's graph, and written per Frame from the pure parameter files
 * (`post/post_params.ts`, `grade_params.ts`, `dof_params.ts`). Only `.value`s are ever written,
 * so a style change never rebuilds the graph. Allocation-free per Frame.
 *
 * @module
 */

import type { DofFocus, DofParams } from "../../post/dof_params.ts";
import type { GradeParams } from "../../post/grade_params.ts";
import type { PostParams } from "../../post/post_params.ts";
import type { LinearRgb, OklabColor } from "../../post/style_vector_reads.ts";
import type { Color, ThreeModule, Vector3 } from "../three_types.ts";
import type { PostTsl, PostUniform } from "../three_types_post.ts";

/** Every uniform the post graphs read. */
export interface PostUniforms {
  readonly aoWeight: PostUniform<number>;
  readonly aoIntensity: PostUniform<number>;
  readonly aoStrength: PostUniform<number>;
  readonly aoTintNorm: PostUniform<Color>;
  readonly bloomStrength: PostUniform<number>;
  readonly bloomRadius: PostUniform<number>;
  readonly bloomThreshold: PostUniform<number>;
  readonly edgeWeight: PostUniform<number>;
  readonly ink: PostUniform<Color>;
  readonly dofTiltWeight: PostUniform<number>;
  readonly dofStageWeight: PostUniform<number>;
  readonly dofDepthFocusWeight: PostUniform<number>;
  readonly dofCenter: PostUniform<number>;
  readonly dofBand: PostUniform<number>;
  readonly dofFalloff: PostUniform<number>;
  readonly dofTiltMaxBlurPx: PostUniform<number>;
  readonly dofHighlightBoost: PostUniform<number>;
  readonly dofFocusDepth: PostUniform<number>;
  readonly dofPlaneDepth: PostUniform<number>;
  readonly dofStageStartDepth: PostUniform<number>;
  readonly dofStageFullDepth: PostUniform<number>;
  readonly dofStageMaxBlurPx: PostUniform<number>;
  readonly dofStageForegroundBlurPx: PostUniform<number>;
  readonly dofStageForegroundStart: PostUniform<number>;
  readonly temperatureScale: PostUniform<Vector3>;
  /** Since M21 (§8.2): unit direction toward the key light in view space (contact shadows). */
  readonly keyLightView: PostUniform<Vector3>;
  readonly liftColor: PostUniform<Color>;
  readonly liftAmount: PostUniform<number>;
  readonly gainScale: PostUniform<Vector3>;
  readonly saturation: PostUniform<number>;
  readonly contrast: PostUniform<number>;
  readonly vignetteIntensity: PostUniform<number>;
  readonly vignetteSmoothness: PostUniform<number>;
  /** OKLab (L, a, b). */
  readonly vignetteLab: PostUniform<Vector3>;
  readonly grain: PostUniform<number>;
  /** Since M18 (§13.7): the Screen Flash colour (linear sRGB) and its alpha 0..1. */
  readonly flashColor: PostUniform<Color>;
  readonly flashAlpha: PostUniform<number>;
  /**
   * Since M18 (§13.7): the Luminance Guard pulls OKLab L down to at most `guardCeiling` with
   * weight `guardWeight` (0 = off).
   */
  readonly guardWeight: PostUniform<number>;
  readonly guardCeiling: PostUniform<number>;
  /** GTAO radius (m): written into the AO node's own radius uniform. */
  aoRadius: number;
}

/** Creates the post uniforms of one backend (neutral values until the first Frame). */
export function createPostUniforms(three: ThreeModule): PostUniforms {
  const tsl = three.TSL as unknown as PostTsl;
  const number = (name: string, value: number) => tsl.uniform(value).setName(`toyart_post_${name}`);
  const color = (name: string) =>
    tsl.uniform(new three.Color("#ffffff")).setName(`toyart_post_${name}`);
  const vector = (name: string, x: number, y: number, z: number) =>
    tsl.uniform(new three.Vector3(x, y, z)).setName(`toyart_post_${name}`);
  return {
    aoWeight: number("aoWeight", 0),
    aoIntensity: number("aoIntensity", 0),
    aoStrength: number("aoStrength", 0),
    aoTintNorm: color("aoTintNorm"),
    bloomStrength: number("bloomStrength", 0),
    bloomRadius: number("bloomRadius", 0),
    bloomThreshold: number("bloomThreshold", 1),
    edgeWeight: number("edgeWeight", 0),
    ink: color("ink"),
    dofTiltWeight: number("dofTiltWeight", 0),
    dofStageWeight: number("dofStageWeight", 0),
    dofDepthFocusWeight: number("dofDepthFocusWeight", 0),
    dofCenter: number("dofCenter", 0.5),
    dofBand: number("dofBand", 0.15),
    dofFalloff: number("dofFalloff", 0.3),
    dofTiltMaxBlurPx: number("dofTiltMaxBlurPx", 0),
    dofHighlightBoost: number("dofHighlightBoost", 1),
    dofFocusDepth: number("dofFocusDepth", 10),
    dofPlaneDepth: number("dofPlaneDepth", 10),
    dofStageStartDepth: number("dofStageStartDepth", 10),
    dofStageFullDepth: number("dofStageFullDepth", 50),
    dofStageMaxBlurPx: number("dofStageMaxBlurPx", 0),
    dofStageForegroundBlurPx: number("dofStageForegroundBlurPx", 0),
    dofStageForegroundStart: number("dofStageForegroundStart", 3),
    temperatureScale: vector("temperatureScale", 1, 1, 1),
    keyLightView: vector("keyLightView", 0, 1, 0),
    liftColor: color("liftColor"),
    liftAmount: number("liftAmount", 0),
    gainScale: vector("gainScale", 1, 1, 1),
    saturation: number("saturation", 1),
    contrast: number("contrast", 1),
    vignetteIntensity: number("vignetteIntensity", 0),
    vignetteSmoothness: number("vignetteSmoothness", 0.5),
    vignetteLab: vector("vignetteLab", 0.3, 0, 0),
    grain: number("grain", 0),
    flashColor: color("flashColor"),
    flashAlpha: number("flashAlpha", 0),
    guardWeight: number("guardWeight", 0),
    guardCeiling: number("guardCeiling", 1),
    aoRadius: 0.5,
  };
}

/** Writes this Frame's parameters into the uniforms (`.value` only, allocation-free). */
export function writePostUniforms(
  uniforms: PostUniforms,
  post: Readonly<PostParams>,
  grade: Readonly<GradeParams>,
  dof: Readonly<DofParams>,
  focus: Readonly<DofFocus>,
): void {
  uniforms.aoWeight.value = post.aoWeight;
  uniforms.aoIntensity.value = post.aoIntensity;
  uniforms.aoStrength.value = post.aoStrength;
  setColor(uniforms.aoTintNorm.value, post.aoTintNorm);
  uniforms.aoRadius = post.aoRadius;
  uniforms.bloomStrength.value = post.bloomStrength;
  uniforms.bloomRadius.value = post.bloomRadius;
  uniforms.bloomThreshold.value = post.bloomThreshold;
  uniforms.edgeWeight.value = post.edgeWeight;
  setColor(uniforms.ink.value, post.ink);

  uniforms.dofTiltWeight.value = dof.tiltWeight;
  uniforms.dofStageWeight.value = dof.stageWeight;
  uniforms.dofDepthFocusWeight.value = dof.depthFocusWeight;
  uniforms.dofCenter.value = focus.center;
  uniforms.dofBand.value = dof.band;
  uniforms.dofFalloff.value = dof.falloff;
  uniforms.dofTiltMaxBlurPx.value = dof.tiltMaxBlurPx;
  uniforms.dofHighlightBoost.value = dof.highlightBoost;
  uniforms.dofFocusDepth.value = focus.focusDepth;
  uniforms.dofPlaneDepth.value = focus.planeDepth;
  uniforms.dofStageStartDepth.value = dof.stageStartDepth;
  uniforms.dofStageFullDepth.value = dof.stageFullDepth;
  uniforms.dofStageMaxBlurPx.value = dof.stageMaxBlurPx;
  uniforms.dofStageForegroundBlurPx.value = dof.stageForegroundBlurPx;
  uniforms.dofStageForegroundStart.value = dof.stageForegroundStart;

  setVector(uniforms.temperatureScale.value, grade.temperatureScale);
  setColor(uniforms.liftColor.value, grade.liftColor);
  uniforms.liftAmount.value = grade.liftAmount;
  setVector(uniforms.gainScale.value, grade.gainScale);
  uniforms.saturation.value = grade.saturation;
  uniforms.contrast.value = grade.contrast;
  uniforms.vignetteIntensity.value = grade.vignetteIntensity;
  uniforms.vignetteSmoothness.value = grade.vignetteSmoothness;
  setLab(uniforms.vignetteLab.value, grade.vignetteLab);
  uniforms.grain.value = grade.grain;
}

function setColor(target: Color, source: Readonly<LinearRgb>): void {
  target.r = source.r;
  target.g = source.g;
  target.b = source.b;
}

function setVector(target: Vector3, source: Readonly<LinearRgb>): void {
  target.x = source.r;
  target.y = source.g;
  target.z = source.b;
}

function setLab(target: Vector3, source: Readonly<OklabColor>): void {
  target.x = source.l;
  target.y = source.a;
  target.z = source.b;
}

/** The accessibility knobs the post graph reads (`renderer.accessibility`, M18 §13.1). */
export interface PostAccessibilityKnobs {
  /** Multiplies DoF blur (tilt-shift and stage), 0..1. */
  readonly tiltShiftScale: number;
  /** Multiplies bloom strength, 0..1. */
  readonly bloomScale: number;
}

/**
 * After {@link writePostUniforms}: scales the DoF blur radii by `tiltShiftScale` and the bloom
 * strength by `bloomScale` (each clamped to 0..1; reduce motion and reduce flashing write 0.5).
 * Uniform values only: no rebuild (I1, ADR 0035). Allocation-free.
 */
export function applyPostAccessibility(
  uniforms: PostUniforms,
  knobs: Readonly<PostAccessibilityKnobs> | undefined,
): void {
  if (knobs === undefined) return;
  const blur = unitScale(knobs.tiltShiftScale);
  uniforms.dofTiltMaxBlurPx.value *= blur;
  uniforms.dofStageMaxBlurPx.value *= blur;
  uniforms.dofStageForegroundBlurPx.value *= blur;
  uniforms.bloomStrength.value *= unitScale(knobs.bloomScale);
}

/** `value` clamped to 0..1; NaN gives 1 (the knob's default). */
function unitScale(value: number): number {
  return !(value === value) || value > 1 ? 1 : value < 0 ? 0 : value;
}
