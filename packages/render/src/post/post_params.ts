/**
 * Post uniforms from the Frame's Style Vector and the Quality Preset (M03 contract §8.1). Pure and
 * allocation-free per call: the backend copies these numbers into the post pipeline's uniforms.
 *
 * Covers the AO stage (tint, strength, intensity, the `floor` bound), bloom, the environment edge
 * ink weight (§7.2) and the 1080 p reference scale. Grade, vignette and grain live in
 * `grade_params.ts`, depth of field in `dof_params.ts`.
 *
 * @module
 */

import { edgeInkWeight } from "../outline/outline_params.ts";
import {
  type AntialiasMethod,
  type QualityLevel,
  type QualitySettings,
  qualitySettings,
} from "../quality.ts";
import {
  channelOffsets,
  createLinearRgb,
  type LinearRgb,
  normalizeBrightest,
  readLinearRgb,
  readWeight,
} from "./style_vector_reads.ts";

/** The art-style reference height: pixel sizes in style data are pixels at 1080 p. */
export const REFERENCE_HEIGHT_PX = 1080;

/** GTAO resolution scale on medium and high (§8.1: half resolution). */
export const AO_RESOLUTION_SCALE = 0.5;

/** Everything the AO, bloom and edge stages read per Frame. */
export interface PostParams {
  /** w(post.ao.enabled): 0 hides AO (the pass still runs). */
  aoWeight: number;
  /** post.ao.intensity: GTAO occlusion scale, `ao' = 1 − intensity · (1 − ao)`. */
  aoIntensity: number;
  /** post.ao.radius in meters (GTAO radius uniform). */
  aoRadius: number;
  /** lighting.shadows.aoStrength: how far occluded color moves toward the AO tint. */
  aoStrength: number;
  /** Linear palette.aoTint divided by its brightest channel (hue and chroma only). */
  readonly aoTintNorm: LinearRgb;
  /** lighting.shadows.minBrightness (the `floor` MRT channel's factor, §6.3). */
  minBrightness: number;
  /** post.bloom.strength × w(post.bloom.enabled). */
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  /** 0.3 × w(outline.enabled) × w(outline.targets=environment) (§7.2; 0 in both presets). */
  edgeWeight: number;
  /** Linear palette.ink: the edge ink color (§7.2). */
  readonly ink: LinearRgb;
}

const OFFSETS = channelOffsets({
  aoEnabled: "post.ao.enabled",
  aoIntensity: "post.ao.intensity",
  aoRadius: "post.ao.radius",
  aoStrength: "lighting.shadows.aoStrength",
  aoTint: "palette.aoTint",
  minBrightness: "lighting.shadows.minBrightness",
  bloomEnabled: "post.bloom.enabled",
  bloomStrength: "post.bloom.strength",
  bloomRadius: "post.bloom.radius",
  bloomThreshold: "post.bloom.threshold",
  outlineEnabled: "outline.enabled",
  outlineEnvironment: "outline.targets=environment",
  ink: "palette.ink",
});

/** Fresh parameters (setup only). */
export function createPostParams(): PostParams {
  return {
    aoWeight: 0,
    aoIntensity: 0,
    aoRadius: 0.5,
    aoStrength: 0,
    aoTintNorm: createLinearRgb(1, 1, 1),
    minBrightness: 0,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 1,
    edgeWeight: 0,
    ink: createLinearRgb(0.05, 0.05, 0.08),
  };
}

/** Fills `out` from the Frame's Style Vector. Allocation-free. */
export function postParamsFromVector(vector: Readonly<Float64Array>, out: PostParams): PostParams {
  out.aoWeight = readWeight(vector, OFFSETS.aoEnabled);
  out.aoIntensity = vector[OFFSETS.aoIntensity];
  out.aoRadius = vector[OFFSETS.aoRadius];
  out.aoStrength = vector[OFFSETS.aoStrength];
  normalizeBrightest(readLinearRgb(vector, OFFSETS.aoTint, out.aoTintNorm));
  out.minBrightness = vector[OFFSETS.minBrightness];
  out.bloomStrength = vector[OFFSETS.bloomStrength] * readWeight(vector, OFFSETS.bloomEnabled);
  out.bloomRadius = vector[OFFSETS.bloomRadius];
  out.bloomThreshold = vector[OFFSETS.bloomThreshold];
  out.edgeWeight = edgeInkWeight(
    readWeight(vector, OFFSETS.outlineEnabled),
    readWeight(vector, OFFSETS.outlineEnvironment),
  );
  readLinearRgb(vector, OFFSETS.ink, out.ink);
  return out;
}

/** The structural post stages a Quality Preset's graph has (§8.1, §8.4). */
export interface PostStages {
  /** MRT `output`, `normal`, `emissive`, `floor` on the scene pass (medium/high). */
  readonly mrt: boolean;
  /** GTAO samples, or 0 when the AO stage is absent (low). */
  readonly aoSamples: number;
  /** Bloom resolution scale, or 0 when bloom is absent (low). */
  readonly bloomResolution: number;
  readonly edgePass: boolean;
  readonly dof: QualitySettings["dof"];
  /**
   * Since M21 (§7): the post anti-aliasing stage after the sRGB encode (stage 7): FXAA, SMAA, or
   * none when the scene pass multisamples.
   */
  readonly antialias: "fxaa" | "smaa" | "none";
  /** MSAA samples of the scene pass (0 or 4). */
  readonly samples: number;
  /** Since M21 (§6.2): the god-ray stage's resolution scale, 0 when the stage is absent. */
  readonly godRayResolution: number;
  /** Since M21 (§8.2): the screen-space contact shadow stage (`ultra`). */
  readonly contactShadows: boolean;
}

/**
 * The stages of a Quality Preset's graph on a backend (see {@link effectiveAntialias}).
 * `canMultisample` is false where the scene pass cannot multisample (default true).
 */
export function postStages(
  level: QualityLevel,
  backend: "webgpu" | "webgl2",
  canMultisample = true,
): PostStages {
  const quality = qualitySettings(level);
  const antialias = effectiveAntialias(level, backend, canMultisample);
  return {
    mrt: quality.ao !== "off" || quality.bloomResolution > 0 || quality.edgePass,
    aoSamples: quality.ao === "gtao16" ? 16 : quality.ao === "gtao8" ? 8 : 0,
    bloomResolution: quality.bloomResolution,
    edgePass: quality.edgePass,
    dof: quality.dof,
    antialias: antialias === "msaa4" ? "none" : antialias,
    samples: antialias === "msaa4" ? 4 : 0,
    godRayResolution: quality.lightShafts === "godRays" ? quality.godRayResolution : 0,
    contactShadows: quality.contactShadows,
  };
}

/**
 * The anti-aliasing method a Quality Preset gets on a backend (renderInfo().effects.antialias,
 * M21 §3.2, §7): `medium` on WebGL2 and every `msaa4` level whose scene pass cannot multisample
 * (`canMultisample` false) get SMAA; otherwise the preset's own method. Default `canMultisample`
 * true.
 */
export function effectiveAntialias(
  level: QualityLevel,
  backend: "webgpu" | "webgl2",
  canMultisample = true,
): AntialiasMethod {
  const requested = qualitySettings(level).antialias;
  if (requested !== "msaa4") return requested;
  if (!canMultisample) return "smaa";
  return backend === "webgl2" && level === "medium" ? "smaa" : "msaa4";
}

/**
 * CPU mirror of AO stage 1 for one pixel (the graph computes the same per pixel):
 * `ao' = 1 − intensity · (1 − ao)`; `c *= mix(1, aoTintNorm, aoStrength · w · (1 − ao'))`;
 * `c = max(c, floor)` per channel, where `floor = litReference · minBrightness` (§8.1).
 */
export function aoComposite(
  color: Readonly<LinearRgb>,
  ao: number,
  floor: Readonly<LinearRgb>,
  params: Readonly<PostParams>,
  out: LinearRgb,
): LinearRgb {
  const occlusion = params.aoIntensity * (1 - ao); // 1 − ao'
  const amount = params.aoStrength * params.aoWeight * occlusion;
  const tint = params.aoTintNorm;
  out.r = Math.max(color.r * (1 + (tint.r - 1) * amount), floor.r);
  out.g = Math.max(color.g * (1 + (tint.g - 1) * amount), floor.g);
  out.b = Math.max(color.b * (1 + (tint.b - 1) * amount), floor.b);
  return out;
}

/** Viewport height over the 1080 p reference: multiplies every style pixel size (§7.1, §8.2). */
export function referenceScale(viewportHeightPx: number): number {
  return viewportHeightPx > 0 ? viewportHeightPx / REFERENCE_HEIGHT_PX : 1;
}
