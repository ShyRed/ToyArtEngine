/**
 * Procedural micro-detail (PROC-12, M03 contract §6.4): one TSL function per detail recipe, chosen
 * by the family at graph build time, tuned only by per-material uniforms (feature frequency,
 * strength, seed offset, glaze pooling). Noise is sampled on the object-space position in meters
 * (no UVs, no textures, no triplanar mapping); amplitudes at `strength = 1` follow
 * `materials/detail_params.ts`.
 *
 * The `lite` material class keeps the albedo detail and drops the normal perturbation (§6.1).
 *
 * @module
 */

import type { DetailRecipeId } from "@toyart/style";
import type { Tsl, TslNode } from "../../three_types.ts";
import { brushDetail } from "./brush.ts";
import { bumpsDetail } from "./bumps.ts";
import { fiberDetail } from "./fiber.ts";
import { fuzzDetail } from "./fuzz.ts";
import { glintsDetail } from "./glints.ts";
import { grainDetail } from "./grain.ts";
import { speckleDetail } from "./speckle.ts";
import { weaveDetail } from "./weave.ts";

/** What a detail recipe reads (all nodes; style values are uniforms, never JS numbers). */
export interface DetailContext {
  /** Object-space position in meters (unit-box position × object scale). */
  readonly position: TslNode;
  /**
   * Render-space world position, meters (low-frequency variation that must not repeat per object).
   * Sample it only through the periodic helpers of `periodic.ts` (M13 §6.4).
   */
  readonly worldPosition: TslNode;
  /** Object-local height 0 (bottom) .. 1 (top). */
  readonly height01: TslNode;
  /** Cycles per meter (`1 / microDetail.scale`). */
  readonly frequency: TslNode;
  readonly strength: TslNode;
  /** The family's constant seed as a noise offset. */
  readonly seed: TslNode;
  readonly glazePooling: TslNode;
  readonly tickTime: TslNode;
  /** Unit vector toward the camera, view space. */
  readonly viewDir: TslNode;
  /** 1 on a Paper Cutout's outer edge band, 0 inside; null outside cutout graphs. */
  readonly edgeBand: TslNode | null;
}

/** What a recipe adds. Absent members add nothing. */
export interface DetailOutput {
  /** OKLab lightness offset of the albedo. */
  readonly albedoL?: TslNode;
  /** OKLab hue offset of the albedo, degrees (felt's low-frequency variation). */
  readonly hueDeg?: TslNode;
  /** Height field in meters for the normal perturbation (full class only). */
  readonly height?: TslNode;
  /** Emissive amount (multiplies the base color), so glints bloom. */
  readonly emissive?: TslNode;
}

/** A detail recipe as a TSL graph builder. */
export type DetailRecipe = (tsl: Tsl, context: DetailContext) => DetailOutput;

/** The recipe graph builders by id (`none` adds nothing). */
export const DETAIL_RECIPE_GRAPHS: Readonly<Record<DetailRecipeId, DetailRecipe>> =
  /* @__PURE__ */ Object.freeze({
    none: () => ({}),
    speckle: speckleDetail,
    bumps: bumpsDetail,
    fuzz: fuzzDetail,
    grain: grainDetail,
    weave: weaveDetail,
    fiber: fiberDetail,
    glints: glintsDetail,
    brush: brushDetail,
  });

/** The resolved detail nodes a toy graph applies. */
export interface DetailNodes {
  readonly albedoL: TslNode;
  readonly hueDeg: TslNode | null;
  /** View-space perturbed normal, or null (lite class, or a recipe without normal detail). */
  readonly normal: TslNode | null;
  readonly emissive: TslNode | null;
}

/** The noise sample position of a recipe: meters × frequency + seed. */
export function detailSamplePosition(tsl: Tsl, context: DetailContext): TslNode {
  return context.position.mul(context.frequency).add(tsl.vec3(context.seed));
}

/**
 * The view-space normal perturbed by a height field (meters), Mikkelsen's surface-gradient bump
 * from screen-space derivatives ("Bump Mapping Unparametrized Surfaces on the GPU").
 */
export function perturbNormal(tsl: Tsl, height: TslNode): TslNode {
  const { abs, cross, dFdx, dFdy, dot, normalize, normalView, positionView, select } = tsl;
  const sigmaX = dFdx(positionView);
  const sigmaY = dFdy(positionView);
  const r1 = cross(sigmaY, normalView);
  const r2 = cross(normalView, sigmaX);
  const det = dot(sigmaX, r1);
  const sign = select(det.lessThan(0), -1, 1);
  const gradient = r1.mul(dFdx(height)).add(r2.mul(dFdy(height))).mul(sign);
  return normalize(normalView.mul(abs(det)).sub(gradient));
}

/** Builds a recipe's nodes for a material class. */
export function buildDetailNodes(
  tsl: Tsl,
  recipe: DetailRecipeId,
  materialClass: "lite" | "full",
  context: DetailContext,
): DetailNodes {
  const output = DETAIL_RECIPE_GRAPHS[recipe](tsl, context);
  return {
    albedoL: output.albedoL ?? tsl.float(0),
    hueDeg: output.hueDeg ?? null,
    normal: materialClass === "full" && output.height !== undefined
      ? perturbNormal(tsl, output.height)
      : null,
    emissive: output.emissive ?? null,
  };
}
