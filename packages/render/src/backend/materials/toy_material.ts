/**
 * The toy graphs (M03 contract §6.1–§6.4): one graph per {@link GraphKey} (detail recipe × material
 * class × kind). Materials with equal GraphKeys get identical shader source, so three.js
 * deduplicates their programs; per-material values are uniforms (`toy_material_uniforms.ts`), and
 * every style input is a uniform, so no style change builds a node (U1, U2).
 *
 * Base color (all kinds): the OKLab vertical gradient by object-local height, the STY-02 hue shift
 * of the bottom toward 270°, the painted edge highlight on convex curvature, the recipe's albedo
 * detail, then the Parallax Layer tint toward `horizon`. Cutout edges add `L + 0.10, C × 0.5`.
 *
 * The mesh kinds (`solid`, `solidTextured`, `placeholder`; M04 §12.4) read object-local height
 * and the detail position from the `toyBindPosition` attribute instead of `positionLocal`: the
 * bind-pose position in the unit box, so patterns stick to skinned and quantized glTF meshes (the
 * cached unit geometries carry it too, equal to their position). `solidTextured` multiplies the
 * result by its sRGB base color map; `placeholder` is the checker toy block of a missing Asset
 * (M04 §12.7): a 0.25 m world-space checker of the base color and the accent color.
 *
 * @module
 */

import { type DetailRecipeId, FAMILY_DETAIL_RECIPE, type MaterialFamilyId } from "@toyart/style";
import type { ToyMaterialKind } from "../../materials/material_key.ts";
import type { ParticleVertexStage } from "../seams.ts";
import type { Texture, Tsl, TslNode } from "../three_types.ts";
import { bakeTerm } from "./bake_term.ts";
import { buildDetailNodes, type DetailContext } from "./detail/detail_node.ts";
import { detailTerm, edgeHighlightSource } from "./detail_term.ts";
import { environmentTerm } from "./environment_term.ts";
import { impostorFadeMask } from "./impostor_fade_term.ts";
import { oklabNodes } from "./oklab_nodes.ts";
import { periodicPosition } from "./periodic.ts";
import { INSTANCE_TINT_ATTRIBUTE } from "../generated/generated_attributes.ts";
import { TOY_BIND_POSITION_ATTRIBUTE } from "./toy_attributes.ts";

export { TOY_BIND_POSITION_ATTRIBUTE } from "./toy_attributes.ts";
import type { ToyMaterialUniforms } from "./toy_material_uniforms.ts";
import type { ToySharedUniforms } from "./toy_uniforms.ts";
import type { GeneratedVertexStage } from "../generated/generated_vertex.ts";

/**
 * A graph kind: the material key kinds plus `tuft` (felt tufts, §9.4) and, since M11, the
 * `generated` attribute-set variants (vertex colors, sway; `generatedInstanced` adds the instance
 * tint and the distance fade; M11 §11.2).
 */
export type ToyGraphKind = ToyMaterialKind | "tuft" | "generated" | "generatedInstanced";

/** True for the M11 generated kinds (they read the `color` and `sway` attributes). */
export function isGeneratedKind(kind: ToyGraphKind): boolean {
  return kind === "generated" || kind === "generatedInstanced";
}

/** Generated vertex colors (linear sRGB, Palette Slot color × shade; M11 §11.2). */
export const GENERATED_COLOR_ATTRIBUTE = "color";

/** Which graph a ToyMaterial uses; all materials with equal GraphKey have identical shader source. */
export interface GraphKey {
  readonly recipe: DetailRecipeId;
  /** low = lite, medium/high = full (§8.4). */
  readonly materialClass: "lite" | "full";
  readonly kind: ToyGraphKind;
}

/**
 * Instanced linear-sRGB color of a particle (written by the particle system at spawn; also the
 * mesh's `instanceColor`, which three multiplies into the diffuse color, so particle materials use
 * a white base color and read this attribute only for their emission).
 */
export const PARTICLE_COLOR_ATTRIBUTE = "particleColor";
/** 1 on a Paper Cutout's outer edge ring, 0 inside (every cutout geometry carries it, §6.1). */
export const EDGE_BAND_ATTRIBUTE = "edgeBand";
/** Optional cutout pattern weights (dots, stripes, swirls); absent = no pattern. */
export const CUTOUT_PATTERN_ATTRIBUTE = "cutoutPattern";
/** Edge length of one placeholder checker cell, meters (M04 §12.7). */
export const PLACEHOLDER_CHECKER_M = 0.25;

/** True for the kinds drawn on meshes and glTF models (they read {@link TOY_BIND_POSITION_ATTRIBUTE}). */
export function isMeshKind(kind: ToyGraphKind): boolean {
  return kind === "solid" || kind === "solidTextured" || kind === "placeholder";
}

/** The recipe of a kind: cutouts always use `fiber`, particles `none`, tufts `fuzz` (§6.1, §9.4). */
export function graphRecipe(family: MaterialFamilyId, kind: ToyGraphKind): DetailRecipeId {
  switch (kind) {
    case "solid":
    case "solidTextured":
    case "generated":
    case "generatedInstanced":
      return FAMILY_DETAIL_RECIPE[family];
    case "cutoutFront":
    case "cutoutEdge":
      return "fiber";
    case "tuft":
      return "fuzz";
    default:
      return "none";
  }
}

/** The GraphKey of a material. */
export function graphKeyOf(
  family: MaterialFamilyId,
  kind: ToyGraphKind,
  materialClass: "lite" | "full",
): GraphKey {
  return { recipe: graphRecipe(family, kind), materialClass, kind };
}

/** `recipe|class|kind`, for counting and caching graphs. */
export function graphKeyId(key: GraphKey): string {
  return `${key.recipe}|${key.materialClass}|${key.kind}`;
}

/** The node slots a graph fills. */
export interface ToyGraph {
  readonly colorNode: TslNode;
  readonly normalNode: TslNode | null;
  readonly emissiveNode: TslNode;
  readonly roughnessNode: TslNode;
  readonly metalnessNode: TslNode;
  readonly positionNode: TslNode | null;
  /** Since M21: the generated kinds' Impostor fade mask (true = draw the pixel); null = none. */
  readonly maskNode: TslNode | null;
}

/** The tuft vertex stage (stream D, `backend/scatter/tuft_vertex.ts`): the swayed position. */
export type TuftVertexStage = (params: { readonly tickTime: TslNode }) => {
  readonly positionNode: TslNode;
};

/** The vertex stages the particle and tuft graphs call (stream D); null = none (static). */
export interface ToyVertexStages {
  readonly particle: ParticleVertexStage | null;
  readonly tuft: TuftVertexStage | null;
  /** Since M11: sway and fade of the generated kinds (absent or null: static). */
  readonly generated?: GeneratedVertexStage | null;
}

/** Per-material inputs of a graph beyond its uniforms. */
export interface ToyGraphInputs {
  /** The base color map of a `solidTextured` material (null: white, the map is not loaded). */
  readonly map: Texture | null;
}

/** What the particle stage may return besides the seam's nodes (stream D's extras). */
interface ParticleStageExtras {
  /** The view-space normal spun with the particle. */
  readonly normalNode?: TslNode;
  readonly color?: TslNode;
  readonly twinkle?: TslNode;
}

/** Builds the nodes of one graph for one material's uniforms. */
export function buildToyGraph(
  tsl: Tsl,
  shared: ToySharedUniforms,
  m: ToyMaterialUniforms,
  key: GraphKey,
  stages: ToyVertexStages,
  inputs: ToyGraphInputs = { map: null },
): ToyGraph {
  const { attribute, fract, mix, positionLocal, sin, vec3 } = tsl;
  const lab = oklabNodes(tsl);
  const particle = key.kind === "particleSolid" || key.kind === "particlePaper" ||
    key.kind === "particleEmissive";
  const generated = isGeneratedKind(key.kind);
  const instanced = key.kind === "generatedInstanced";
  // Generated meshes: base color = vertex color × the material's tint (M11 §11.2).
  const base = generated
    ? attribute(GENERATED_COLOR_ATTRIBUTE, "vec3").mul(m.baseColor)
    : m.baseColor;

  let positionNode: TslNode | null = null;
  // Particle emission is the particle's own color (its diffuse color comes from instanceColor).
  let emissionColor: TslNode = base;
  let twinkle: TslNode | null = null;
  let particleNormal: TslNode | null = null;
  if (particle) {
    const stage = stages.particle?.({ tickTime: shared.tickTime }) as
      | (ReturnType<ParticleVertexStage> & ParticleStageExtras)
      | undefined;
    positionNode = stage?.positionNode ?? null;
    particleNormal = stage?.normalNode ?? null;
    emissionColor = stage?.color ?? attribute(PARTICLE_COLOR_ATTRIBUTE, "vec3");
    if (key.kind === "particleEmissive") twinkle = stage?.twinkle ?? null;
  } else if (key.kind === "tuft") {
    positionNode = stages.tuft?.({ tickTime: shared.tickTime }).positionNode ?? null;
  } else if (generated) {
    positionNode = stages.generated?.({ tickTime: shared.tickTime, instanced }).positionNode ??
      null;
  }

  const local = isMeshKind(key.kind)
    ? attribute(TOY_BIND_POSITION_ATTRIBUTE, "vec3")
    : generated
    ? tsl.positionGeometry
    : positionLocal;
  const height01 = local.y.add(0.5).saturate();
  const context: DetailContext = {
    position: local.mul(tsl.modelScale),
    worldPosition: tsl.positionWorld,
    height01,
    frequency: m.detailFrequency,
    strength: m.detailStrength,
    seed: m.detailSeed,
    glazePooling: m.glazePooling,
    tickTime: shared.tickTime,
    viewDir: tsl.positionViewDirection,
    edgeBand: key.kind === "cutoutFront" ? attribute(EDGE_BAND_ATTRIBUTE, "float") : null,
  };
  const detail = buildDetailNodes(tsl, key.recipe, key.materialClass, context);
  // M21 seams (bake, mesh detail, environment light): a null member adds no node.
  const terms = { tsl, shared, material: m, key };
  const bake = bakeTerm(terms, {
    position: context.position,
    normal: detail.normal ?? tsl.normalView,
  });
  const meshDetail = detailTerm(terms);
  const environment = environmentTerm(terms);

  // OKLab edits: gradient, hue shift toward 270° at the bottom, edge highlight, detail.
  let color = lab.toOklab(base);
  const hue = lab.hueDeg(color);
  const towardViolet = fract(hue.negate().add(270 + 540).div(360)).mul(360).sub(180);
  // Generated meshes carry their vertical gradient in the vertex shade (M11 §3.4): no second one.
  const shiftLimit = generated ? tsl.float(0) : shared.gradientHueShiftDeg.mul(height01.oneMinus());
  let hueShift = towardViolet.clamp(shiftLimit.negate(), shiftLimit);
  if (detail.hueDeg !== null) hueShift = hueShift.add(detail.hueDeg);
  const tint = instanced ? attribute(INSTANCE_TINT_ATTRIBUTE, "vec2") : null;
  if (tint !== null) hueShift = hueShift.add(tint.y);
  color = lab.rotateHue(color, hueShift);
  const gradient = generated
    ? tint?.x ?? tsl.float(0)
    : mix(shared.gradientBottom, shared.gradientTop, height01);
  // One edge highlight per pixel: generated meshes take theirs from the mesh detail term.
  let lightness = gradient.add(detail.albedoL).add(patternLightness(tsl, key));
  if (edgeHighlightSource(key.kind) === "screenSpace") {
    lightness = lightness.add(edgeHighlight(tsl, shared));
  }
  if (bake.albedoL !== null) lightness = lightness.add(bake.albedoL);
  if (meshDetail.lightness !== null) lightness = lightness.add(meshDetail.lightness);
  color = vec3(color.x.add(lightness), color.y, color.z);
  if (key.kind === "cutoutEdge") color = vec3(color.x.add(0.1), color.y.mul(0.5), color.z.mul(0.5));

  // Parallax Layer: tint toward horizon, lift, contrast around L 0.75 (neutral 0 / 0 / 1).
  color = mix(color, lab.toOklab(shared.horizon), m.parallaxTint);
  const parallaxL = color.x.add(m.parallaxLightness).sub(0.75).mul(m.parallaxContrast).add(0.75);
  let colorNode = lab.toLinear(vec3(parallaxL, color.y, color.z));
  if (key.kind === "solidTextured" && inputs.map !== null) {
    colorNode = colorNode.mul(tsl.texture(inputs.map, tsl.uv()).xyz);
  }
  if (key.kind === "placeholder") colorNode = placeholderChecker(tsl, colorNode, m, lab);
  if (environment.diffuse !== null) colorNode = colorNode.add(colorNode.mul(environment.diffuse));
  if (environment.reflection !== null) colorNode = colorNode.add(environment.reflection);
  let roughnessNode: TslNode = m.roughness;
  if (bake.roughness !== null) roughnessNode = roughnessNode.add(bake.roughness);
  if (meshDetail.roughness !== null) roughnessNode = roughnessNode.add(meshDetail.roughness);

  const pulse = sin(m.emissivePulsePhase.mul(2 * Math.PI))
    .mul(m.emissivePulseAmount)
    .add(1);
  let emissive = emissionColor.mul(m.emissiveIntensity).mul(pulse);
  if (twinkle !== null) emissive = emissive.mul(twinkle);
  if (detail.emissive !== null) emissive = emissive.add(base.mul(detail.emissive));

  return {
    colorNode,
    normalNode: bake.normal ?? detail.normal ?? particleNormal,
    emissiveNode: emissive,
    roughnessNode,
    metalnessNode: m.metalness,
    positionNode,
    maskNode: impostorFadeMask(terms),
  };
}

/** `edgeHighlight · smoothstep(10, 40, curvature)` on convex edges (1/m curvature, §6.3). */
function edgeHighlight(tsl: Tsl, shared: ToySharedUniforms): TslNode {
  const { dFdx, dFdy, dot, fwidth, length, max, normalWorldGeometry, positionWorld, smoothstep } =
    tsl;
  const curvature = length(fwidth(normalWorldGeometry)).div(
    max(length(fwidth(positionWorld)), 1e-4),
  );
  const convexity = dot(dFdx(normalWorldGeometry), dFdx(positionWorld))
    .add(dot(dFdy(normalWorldGeometry), dFdy(positionWorld)));
  return shared.edgeHighlight.mul(smoothstep(10, 40, curvature)).mul(tsl.step(1e-9, convexity));
}

/**
 * The checker toy block (M04 §12.7): cells of {@link PLACEHOLDER_CHECKER_M} in world space alternate
 * between the shaded base color (cream) and the accent color (hazard) at the same OKLab lightness
 * edits, so the block reads lit and readable.
 */
function placeholderChecker(
  tsl: Tsl,
  shadedBase: TslNode,
  m: ToyMaterialUniforms,
  lab: ReturnType<typeof oklabNodes>,
): TslNode {
  const { floor, fract, vec3 } = tsl;
  // Wrapped on the Floating Origin tile (M13 §6.4): 4096 cells per tile keep the parity.
  const cell = floor(periodicPosition(tsl, tsl.positionWorld).div(PLACEHOLDER_CHECKER_M));
  const parity = fract(cell.x.add(cell.y).add(cell.z).mul(0.5)).mul(2);
  const baseLab = lab.toOklab(m.baseColor);
  const accentLab = lab.toOklab(m.accentColor);
  const shaded = lab.toOklab(shadedBase);
  const lift = shaded.x.sub(baseLab.x);
  const accent = lab.toLinear(vec3(accentLab.x.add(lift), accentLab.y, accentLab.z));
  return tsl.mix(shadedBase, accent, parity);
}

/** Cutout pattern weights (dots, stripes, swirls) as ±0.06 L, from the optional attribute. */
function patternLightness(tsl: Tsl, key: GraphKey): TslNode {
  if (key.kind !== "cutoutFront") return tsl.float(0);
  const { attribute, length, positionLocal, sin, smoothstep } = tsl;
  const weights = attribute(CUTOUT_PATTERN_ATTRIBUTE, "vec3");
  const p = positionLocal.mul(tsl.modelScale);
  const dots = smoothstep(0.35, 0.25, length(tsl.fract(p.xy.mul(8)).sub(0.5))).mul(2).sub(1);
  const stripes = sin(p.x.add(p.y).mul(40));
  const swirls = sin(length(p.xy).mul(30).add(tsl.atan(p.y, p.x).mul(3)));
  return weights.x.mul(dots).add(weights.y.mul(stripes)).add(weights.z.mul(swirls)).mul(0.06);
}
