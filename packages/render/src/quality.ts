/**
 * Quality Presets (REN-01, REN-23; M03 contract §8.4): exactly what each level changes. Pure and
 * backend-free. A Quality Preset never changes art direction (outline method, rim, colored shadows,
 * blob shadows, grade, sky, fog): only cost.
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import { renderErrors } from "./render_errors.ts";

/**
 * A Quality Preset name ("auto" is resolved by engine before it reaches render). Since M21
 * (REN-40, ADR 0129) `ultra` is the opt-in fourth level for strong GPUs.
 */
export type QualityLevel = "low" | "medium" | "high" | "ultra";

/** Ordered from cheapest to most expensive; Adaptive Quality steps along this order. */
export const QUALITY_LEVELS: readonly QualityLevel[] = /* @__PURE__ */ Object.freeze([
  "low",
  "medium",
  "high",
  "ultra",
]);

/**
 * Since M21 (§3.3): the levels the engine may pick on its own (the start pick and Adaptive
 * Quality's step up). `ultra` is only ever the Player's choice.
 */
export const AUTO_QUALITY_LEVELS: readonly QualityLevel[] = /* @__PURE__ */ Object.freeze([
  "low",
  "medium",
  "high",
]);

/** The anti-aliasing method of a Quality Preset (M21 §7: SMAA joins FXAA and MSAA 4×). */
export type AntialiasMethod = "fxaa" | "smaa" | "msaa4";

/** What a Quality Preset changes (§8.4 table). */
export interface QualitySettings {
  /** Upper bound of the drawing buffer's device pixel ratio. */
  readonly pixelRatioCap: number;
  /**
   * The requested method; qualitySettings is pure and backend-free. `effectiveAntialias` turns
   * `msaa4` into `smaa` where the scene pass cannot multisample (medium on WebGL2, M21 §3.2), and
   * renderInfo().effects.antialias reports the result.
   */
  readonly antialias: AntialiasMethod;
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

  // Since M21 (§3.2; all numbers TUNED).

  /** Face size of the environment cube in px (REN-33, §5). */
  readonly environmentMapSize: number;
  /** "single": the lite material class reads the map at one fixed roughness level (§3.2 ²). */
  readonly environmentReflections: "single" | "full";
  /** Shaft Cards on `low`/`medium`, the screen-space god-ray stage on `high`/`ultra` (§6). */
  readonly lightShafts: "cards" | "godRays";
  /** Resolution scale of the god-ray stage; 0 when it is absent. */
  readonly godRayResolution: number;
  /** Shadow cascades for the rigs of §8.1 (0 = one fitted map). */
  readonly shadowCascades: number;
  /**
   * The smallest caster the far shadow cascade draws, as a diameter in far-cascade texels
   * (M23 §5.2); 0 when there are no shadow maps. Smaller casters still shadow in the near cascade.
   */
  readonly shadowFarCasterTexels: number;
  /** Shadow map filter: PCSS at `ultra`, PCF elsewhere (§8.1). */
  readonly shadowFilter: "pcf" | "pcss";
  /** Screen-space contact shadows (§8.2, `ultra` only). */
  readonly contactShadows: boolean;
  /** Ambient occlusion resolution scale; 0 when AO is absent. */
  readonly aoResolution: number;
  /** Texture Bake size in px (§11). */
  readonly textureBakeSize: number;
  /** GPU bytes the Texture Bakes of one Level may use (§11.2, TAE2024 above it). */
  readonly textureBakeGpuBytes: number;
  /** Grass blades drawn at most (§12; equals `limits.grassBlades` of the Budget File). */
  readonly grassBlades: number;
  /** Metres from the camera within which grass is drawn as blades (cards beyond, §12.2). */
  readonly grassBladeRangeM: number;
  /** Metres beyond which foliage turns into Impostors (× drawDistanceScale, §13). */
  readonly impostorDistanceM: number;
  /** Px per Impostor view cell (§13). */
  readonly impostorViewSize: number;
  /** Toy Figure detail 0–3 (§15). */
  readonly figureDetail: number;
  /** Triangle budget of one Toy Figure (§15.1). */
  readonly figureTriangles: number;
  /** Pipelines a Level may have after warm-up (§9.2; equals `limits.pipelines` of the Budget File). */
  readonly pipelineBudget: number;
}

/** The M13 Streaming Rings (render 3, low detail 6) that `medium` and above keep. */
const FULL_RINGS = /* @__PURE__ */ Object.freeze({ render: 3, lowDetail: 6 });

const MIB = 1024 * 1024;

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
    environmentMapSize: 64,
    environmentReflections: "single",
    lightShafts: "cards",
    godRayResolution: 0,
    shadowCascades: 0,
    shadowFarCasterTexels: 0,
    shadowFilter: "pcf",
    contactShadows: false,
    aoResolution: 0,
    textureBakeSize: 256,
    textureBakeGpuBytes: 16 * MIB,
    grassBlades: 20_000,
    grassBladeRangeM: 18,
    impostorDistanceM: 20,
    impostorViewSize: 64,
    figureDetail: 0,
    figureTriangles: 1_500,
    pipelineBudget: 64,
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
    environmentMapSize: 128,
    environmentReflections: "full",
    lightShafts: "cards",
    godRayResolution: 0,
    shadowCascades: 2,
    shadowFarCasterTexels: 6,
    shadowFilter: "pcf",
    contactShadows: false,
    aoResolution: 0.5,
    textureBakeSize: 512,
    textureBakeGpuBytes: 32 * MIB,
    grassBlades: 60_000,
    grassBladeRangeM: 28,
    impostorDistanceM: 28,
    impostorViewSize: 96,
    figureDetail: 1,
    figureTriangles: 2_500,
    pipelineBudget: 96,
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
    environmentMapSize: 256,
    environmentReflections: "full",
    lightShafts: "godRays",
    godRayResolution: 0.5,
    shadowCascades: 2,
    shadowFarCasterTexels: 8,
    shadowFilter: "pcf",
    contactShadows: false,
    aoResolution: 0.5,
    textureBakeSize: 512,
    textureBakeGpuBytes: 48 * MIB,
    grassBlades: 150_000,
    grassBladeRangeM: 40,
    impostorDistanceM: 35,
    impostorViewSize: 128,
    figureDetail: 2,
    figureTriangles: 4_000,
    pipelineBudget: 128,
  }),
  ultra: Object.freeze({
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
    drawDistanceScale: 1.25,
    textureMipSkip: 0,
    meshLodBias: 0,
    animationLodScale: 1.25,
    openWorldRings: FULL_RINGS,
    environmentMapSize: 256,
    environmentReflections: "full",
    lightShafts: "godRays",
    godRayResolution: 1,
    shadowCascades: 2,
    shadowFarCasterTexels: 6,
    shadowFilter: "pcss",
    contactShadows: true,
    aoResolution: 1,
    textureBakeSize: 1024,
    textureBakeGpuBytes: 96 * MIB,
    grassBlades: 300_000,
    grassBladeRangeM: 55,
    impostorDistanceM: 50,
    impostorViewSize: 192,
    figureDetail: 3,
    figureTriangles: 6_000,
    pipelineBudget: 160,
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
