/**
 * Quality Presets (REN-01, REN-23; M03 contract §8.4): exactly what each level changes. Pure and
 * backend-free. A Quality Preset never changes art direction (outline method, rim, colored shadows,
 * blob shadows, grade, sky, fog): only cost.
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import { renderErrors } from "./render_errors.ts";

/** A Quality Preset name ("auto" is resolved by engine before it reaches render). */
export type QualityLevel = "low" | "medium" | "high";

/** Every Quality Preset, cheapest first. */
export const QUALITY_LEVELS: readonly QualityLevel[] = Object.freeze(["low", "medium", "high"]);

/** What a Quality Preset changes (§8.4 table). */
export interface QualitySettings {
  /** Upper bound of the drawing buffer's device pixel ratio. */
  readonly pixelRatioCap: number;
  /** The requested method; qualitySettings is pure and backend-free. medium returns "msaa4"; the
   *  WebGL2 backend downgrades medium to "fxaa", and renderInfo().effects.antialias reports the result. */
  readonly antialias: "fxaa" | "msaa4";
  /** 0 = no shadow map (blob shadows remain). */
  readonly shadowMapSize: number;
  /** Point lights in the pool. */
  readonly maxLocalLights: number;
  /** Spot lights in the pool. */
  readonly maxSpotLights: number;
  /** Ambient occlusion: absent, or GTAO with 8 or 16 samples at half resolution. */
  readonly ao: "off" | "gtao8" | "gtao16";
  /** 0 = bloom absent. */
  readonly bloomResolution: number;
  /** Depth of field blur levels: one 5-tap blur at 1/4 resolution, or three fixed levels (§8.2). */
  readonly dof: "lite" | "medium" | "high";
  /** high only. */
  readonly edgePass: boolean;
  /** limited = player, collectible, hazard. */
  readonly outlineRoles: "limited" | "all";
  /** Toy material graph class: "lite" drops sheen and clearcoat (§6.1). */
  readonly materialClass: "lite" | "full";
  /** Octaves of the sky's cloud noise. */
  readonly skyCloudOctaves: number;
  /** Multiplies the particle count of every burst. */
  readonly particleMultiplier: number;
  /** Ring buffer size of each particle mesh (one mesh per shape and material). */
  readonly particleCapacity: number;
  /** Multiplies the felt tuft density (feltTufts, M03 §9.4). */
  readonly scatterDensity: number;
  /**
   * Since M11 (PROC-11): fraction of generated decor drawn. Scatter instances are sorted by rank,
   * so the batch count becomes `upperBound(ranks, decorDensity)` (M11 contract §11.4).
   */
  readonly decorDensity: number;
  /** Multiplies LAYER_CULL_DISTANCE.decor. */
  readonly drawDistanceScale: number;
  /**
   * Since M18 (AST-18, §11): top KTX2 mip levels the texture loader drops for textures of 512 px
   * and more (read at load time).
   */
  readonly textureMipSkip: number;
  /** Since M18 (AST-18, §11): mesh LOD levels added by `selectLodLevel` (coarser). */
  readonly meshLodBias: number;
  /** Since M18 (ANI-15, §10): multiplies the Animation LOD distances. */
  readonly animationLodScale: number;
  /** Since M18 (§11): the Streaming Rings an Open World client requests on this level. */
  readonly openWorldRings: { readonly render: number; readonly lowDetail: number };
}

/** The M13 Streaming Rings (render 3, low detail 6) that `medium` and `high` keep. */
const FULL_RINGS = Object.freeze({ render: 3, lowDetail: 6 });

const QUALITY_SETTINGS: Readonly<Record<QualityLevel, QualitySettings>> = {
  low: Object.freeze({
    pixelRatioCap: 1,
    antialias: "fxaa",
    shadowMapSize: 0,
    maxLocalLights: 1,
    maxSpotLights: 0,
    ao: "off",
    bloomResolution: 0,
    dof: "lite",
    edgePass: false,
    outlineRoles: "limited",
    materialClass: "lite",
    skyCloudOctaves: 1,
    particleMultiplier: 0.5,
    particleCapacity: 1024,
    scatterDensity: 1 / 6,
    decorDensity: 0.25,
    drawDistanceScale: 0.6,
    textureMipSkip: 1,
    meshLodBias: 1,
    animationLodScale: 0.5,
    openWorldRings: Object.freeze({ render: 2, lowDetail: 4 }),
  }),
  medium: Object.freeze({
    pixelRatioCap: 1.5,
    antialias: "msaa4",
    shadowMapSize: 1024,
    maxLocalLights: 4,
    maxSpotLights: 1,
    ao: "gtao8",
    bloomResolution: 0.25,
    dof: "medium",
    edgePass: false,
    outlineRoles: "all",
    materialClass: "full",
    skyCloudOctaves: 2,
    particleMultiplier: 0.75,
    particleCapacity: 2048,
    scatterDensity: 0.5,
    decorDensity: 0.6,
    drawDistanceScale: 0.8,
    textureMipSkip: 0,
    meshLodBias: 0,
    animationLodScale: 0.75,
    openWorldRings: FULL_RINGS,
  }),
  high: Object.freeze({
    pixelRatioCap: 2,
    antialias: "msaa4",
    shadowMapSize: 2048,
    maxLocalLights: 8,
    maxSpotLights: 2,
    ao: "gtao16",
    bloomResolution: 0.5,
    dof: "high",
    edgePass: true,
    outlineRoles: "all",
    materialClass: "full",
    skyCloudOctaves: 3,
    particleMultiplier: 1,
    particleCapacity: 4096,
    scatterDensity: 1,
    decorDensity: 1,
    drawDistanceScale: 1,
    textureMipSkip: 0,
    meshLodBias: 0,
    animationLodScale: 1,
    openWorldRings: FULL_RINGS,
  }),
};

/** The settings of a Quality Preset (a frozen, shared object). Unknown level: TAE2009 (thrown). */
export function qualitySettings(level: QualityLevel): QualitySettings {
  if (!Object.hasOwn(QUALITY_SETTINGS, level)) {
    throw renderErrors.unknownQualityPreset({
      level: String(level),
      candidates: didYouMean(String(level), QUALITY_LEVELS),
    });
  }
  return QUALITY_SETTINGS[level];
}
