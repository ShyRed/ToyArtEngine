/**
 * Per-family uniform values of the toy uber-material (M03 contract §6.2), read from the Style
 * Vector. Pure and allocation-free after the first call per family.
 *
 * Absent optional terms are already encoded by the style package (`ABSENT_VALUES`): sheen and
 * clearcoat 0, emissive intensity 0 / period 1 / amount 0, a missing family `wrap` = `shading.wrap`.
 *
 * @module
 */

import { deriveSeed } from "@toyart/core";
import { type MaterialFamilyId, styleChannel } from "@toyart/style";

/** The per-material uniform values one Material Family drives. */
export interface FamilyParams {
  readonly roughness: number;
  readonly metalness: number;
  /** The family's wrap (`shading.wrap` when the family has none). */
  readonly wrap: number;
  readonly sheenAmount: number;
  readonly sheenRoughness: number;
  readonly sheenLighten: number;
  readonly clearcoatAmount: number;
  readonly clearcoatRoughness: number;
  readonly specularWeight: number;
  readonly glazePooling: number;
  /** Detail feature size, meters. */
  readonly detailScale: number;
  readonly detailStrength: number;
  readonly emissiveIntensity: number;
  readonly emissivePulsePeriodS: number;
  readonly emissivePulseAmount: number;
  /** Texture Bake albedo strength, 0–1 (M21 §11.1). */
  readonly bakeStrength: number;
  /** Texture Bake normal strength, 0–1. */
  readonly bakeNormalStrength: number;
  /** Metres per bake tile (the sampling scale). */
  readonly bakeTileM: number;
  /** Edge-wear band strength from the mesh detail, 0–1 (M21 §10; absent = 0). */
  readonly wear: number;
}

/** A writable {@link FamilyParams} (callers keep one and refill it). */
export type MutableFamilyParams = { -readonly [K in keyof FamilyParams]: FamilyParams[K] };

/** The schema path below `materials.<family>.` of each value. */
const FIELD_PATHS: Readonly<Record<keyof FamilyParams, string>> = {
  roughness: "roughness",
  metalness: "metalness",
  wrap: "wrap",
  sheenAmount: "sheen.amount",
  sheenRoughness: "sheen.roughness",
  sheenLighten: "sheen.lighten",
  clearcoatAmount: "clearcoat.amount",
  clearcoatRoughness: "clearcoat.roughness",
  specularWeight: "specularWeight",
  glazePooling: "glazePooling",
  detailScale: "microDetail.scale",
  detailStrength: "microDetail.strength",
  emissiveIntensity: "emissive.intensity",
  emissivePulsePeriodS: "emissive.pulsePeriodS",
  emissivePulseAmount: "emissive.pulseAmount",
  bakeStrength: "bake.strength",
  bakeNormalStrength: "bake.normalStrength",
  bakeTileM: "bake.tileM",
  wear: "wear",
};

/** Every value name, in a fixed order. */
export const FAMILY_PARAM_NAMES: readonly (keyof FamilyParams)[] = /* @__PURE__ */ Object.freeze(
  Object.keys(FIELD_PATHS) as (keyof FamilyParams)[],
);

/** Index of each value in {@link FAMILY_PARAM_NAMES} and in {@link familyChannelOffsets}. */
export const FAMILY_PARAM_INDEX: Readonly<Record<keyof FamilyParams, number>> =
  /* @__PURE__ */ Object.freeze(
    Object.fromEntries(FAMILY_PARAM_NAMES.map((name, index) => [name, index])) as Record<
      keyof FamilyParams,
      number
    >,
  );

/** Style Vector offsets of one family, aligned with {@link FAMILY_PARAM_NAMES}. */
const offsetCache = new Map<MaterialFamilyId, Int32Array>();

/** The Style Vector offsets of a family's values, aligned with {@link FAMILY_PARAM_NAMES} (cached). */
export function familyChannelOffsets(family: MaterialFamilyId): Readonly<Int32Array> {
  return offsetCache.get(family) ?? cacheOffsets(family);
}

/** Looks the offsets up once (kept out of the hot function, which must not allocate a closure). */
function cacheOffsets(family: MaterialFamilyId): Int32Array {
  const offsets = Int32Array.from(
    FAMILY_PARAM_NAMES,
    (name) => styleChannel(`materials.${family}.${FIELD_PATHS[name]}`),
  );
  offsetCache.set(family, offsets);
  return offsets;
}

/** A params object with every value 0.5 (a double, so the fields start as doubles). */
export function createFamilyParams(): MutableFamilyParams {
  return {
    roughness: 0.5,
    metalness: 0.5,
    wrap: 0.5,
    sheenAmount: 0.5,
    sheenRoughness: 0.5,
    sheenLighten: 0.5,
    clearcoatAmount: 0.5,
    clearcoatRoughness: 0.5,
    specularWeight: 0.5,
    glazePooling: 0.5,
    detailScale: 0.5,
    detailStrength: 0.5,
    emissiveIntensity: 0.5,
    emissivePulsePeriodS: 0.5,
    emissivePulseAmount: 0.5,
    bakeStrength: 0.5,
    bakeNormalStrength: 0.5,
    bakeTileM: 0.5,
    wear: 0.5,
  };
}

/**
 * Writes a family's values from a Style Vector into `out`. Allocation-free once cached (named,
 * monomorphic stores, so V8 keeps every field an in-place double).
 */
export function readFamilyParams(
  vector: Readonly<Float64Array>,
  family: MaterialFamilyId,
  out: MutableFamilyParams,
): MutableFamilyParams {
  const o = familyChannelOffsets(family);
  out.roughness = vector[o[0]];
  out.metalness = vector[o[1]];
  out.wrap = vector[o[2]];
  out.sheenAmount = vector[o[3]];
  out.sheenRoughness = vector[o[4]];
  out.sheenLighten = vector[o[5]];
  out.clearcoatAmount = vector[o[6]];
  out.clearcoatRoughness = vector[o[7]];
  out.specularWeight = vector[o[8]];
  out.glazePooling = vector[o[9]];
  out.detailScale = vector[o[10]];
  out.detailStrength = vector[o[11]];
  out.emissiveIntensity = vector[o[12]];
  out.emissivePulsePeriodS = vector[o[13]];
  out.emissivePulseAmount = vector[o[14]];
  out.bakeStrength = vector[o[15]];
  out.bakeNormalStrength = vector[o[16]];
  out.bakeTileM = vector[o[17]];
  out.wear = vector[o[18]];
  return out;
}

/** The constant detail seed of a family (ADR 0026): `deriveSeed(0x70ad, family)`. */
export function familyDetailSeed(family: MaterialFamilyId): number {
  return deriveSeed(0x70ad, family);
}
