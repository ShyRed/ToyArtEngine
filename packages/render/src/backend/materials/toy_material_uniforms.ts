/**
 * The per-material uniforms of a toy material (M03 contract §6.2): plain `uniform()`s owned by one
 * material, written by `ToyMaterials.applyStyle` from the Frame's Style and Palette Vectors. Each
 * material of a graph has its own set, so materials sharing a graph differ only in values.
 *
 * @module
 */

import type { Color, Texture, ThreeModule, TslNode, TslUniform } from "../three_types.ts";
import { neutralBakeTexture } from "../bakes/bake_textures.ts";

/**
 * The material's Texture Bake (M21 §11.2): a texture node whose `value` the bake binder swaps
 * (neutral 1×1 until the bake is resident); graphs sample it through {@link BakeMapNode.sample},
 * so a swap is a binding change, never a build.
 */
export interface BakeMapNode extends TslNode {
  value: Texture;
  /** A sample of this texture at `uv` (shares the texture binding). */
  sample(uv: TslNode): TslNode;
}

/** The per-material uniforms (§6.2 table). */
export interface ToyMaterialUniforms {
  /** Linear sRGB base color (Palette Vector slot, or the authored hex). */
  readonly baseColor: TslUniform<Color>;
  readonly roughness: TslUniform<number>;
  readonly metalness: TslUniform<number>;
  readonly wrap: TslUniform<number>;
  readonly sheenAmount: TslUniform<number>;
  readonly sheenRoughness: TslUniform<number>;
  readonly sheenLighten: TslUniform<number>;
  readonly clearcoatAmount: TslUniform<number>;
  readonly clearcoatRoughness: TslUniform<number>;
  readonly specularWeight: TslUniform<number>;
  readonly glazePooling: TslUniform<number>;
  /** Cycles per meter (`1 / microDetail.scale`). */
  readonly detailFrequency: TslUniform<number>;
  readonly detailStrength: TslUniform<number>;
  /** The family's constant seed as a noise offset. */
  readonly detailSeed: TslUniform<number>;
  readonly emissiveIntensity: TslUniform<number>;
  /** The family's emissive pulse phase in cycles, integrated per Tick (`tick_phases.ts`). */
  readonly emissivePulsePhase: TslUniform<number>;
  readonly emissivePulseAmount: TslUniform<number>;
  /** `styleOverride.rimScale` × (`rim.environmentScale` for environment, else 1). */
  readonly rimScale: TslUniform<number>;
  readonly parallaxTint: TslUniform<number>;
  readonly parallaxLightness: TslUniform<number>;
  readonly parallaxContrast: TslUniform<number>;
  /** Linear sRGB second color of the `placeholder` kind (`hazard`, M04 §12.7); unused by other kinds. */
  readonly accentColor: TslUniform<Color>;
  /** M21 §11: the material's bake texture (see {@link BakeMapNode}). */
  readonly bakeMap: BakeMapNode;
  /** `materials[family].bake.strength`: albedo, cavity and roughness change of the bake. */
  readonly bakeStrength: TslUniform<number>;
  /** `materials[family].bake.normalStrength`. */
  readonly bakeNormalStrength: TslUniform<number>;
  /** Bake tiles per metre (`1 / tileM`; a part's own spec wins over style). */
  readonly bakeFrequency: TslUniform<number>;
  /** M21 §10: `materials[family].wear`, the edge-wear band of the mesh detail. */
  readonly wear: TslUniform<number>;
  /** M21 §10: `lighting.shadows.aoStrength`, the cavity darkening of the mesh detail's AO. */
  readonly meshAoStrength: TslUniform<number>;
}

/** Number uniform names, in a fixed order (tests and the write audit iterate them). */
export const TOY_MATERIAL_NUMBER_UNIFORMS: readonly Exclude<
  keyof ToyMaterialUniforms,
  "baseColor" | "accentColor"
>[] = [
  "roughness",
  "metalness",
  "wrap",
  "sheenAmount",
  "sheenRoughness",
  "sheenLighten",
  "clearcoatAmount",
  "clearcoatRoughness",
  "specularWeight",
  "glazePooling",
  "detailFrequency",
  "detailStrength",
  "detailSeed",
  "emissiveIntensity",
  "emissivePulsePhase",
  "emissivePulseAmount",
  "rimScale",
  "parallaxTint",
  "parallaxLightness",
  "parallaxContrast",
  "bakeStrength",
  "bakeNormalStrength",
  "bakeFrequency",
  "wear",
  "meshAoStrength",
];

/**
 * A fresh uniform set with neutral values (no detail, no emission, rim scale 1, no parallax, the
 * neutral bake at strength 0, no wear, no mesh AO).
 */
export function createToyMaterialUniforms(three: ThreeModule): ToyMaterialUniforms {
  const { uniform, texture } = three.TSL;
  return {
    baseColor: uniform(new three.Color("#ffffff")),
    roughness: uniform(0.5),
    metalness: uniform(0),
    wrap: uniform(0.3),
    sheenAmount: uniform(0),
    sheenRoughness: uniform(0),
    sheenLighten: uniform(0),
    clearcoatAmount: uniform(0),
    clearcoatRoughness: uniform(0),
    specularWeight: uniform(0),
    glazePooling: uniform(0),
    detailFrequency: uniform(1),
    detailStrength: uniform(0),
    detailSeed: uniform(0),
    emissiveIntensity: uniform(0),
    emissivePulsePhase: uniform(0),
    emissivePulseAmount: uniform(0),
    rimScale: uniform(1),
    parallaxTint: uniform(0),
    parallaxLightness: uniform(0),
    parallaxContrast: uniform(1),
    accentColor: uniform(new three.Color("#ffffff")),
    bakeMap: texture(neutralBakeTexture(three)) as BakeMapNode,
    bakeStrength: uniform(0),
    bakeNormalStrength: uniform(0),
    bakeFrequency: uniform(1),
    wear: uniform(0),
    meshAoStrength: uniform(0),
  };
}
