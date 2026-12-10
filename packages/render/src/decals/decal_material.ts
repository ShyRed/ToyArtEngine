/**
 * The decal material (M16 contract §16, REN-16): a `MeshStandardNodeMaterial` lit by the toy
 * lighting model (the Style's toon bands, shadow tint, floor and rim), reading the per-material
 * uniforms of a toy material of family `paper` in the decal's colour, so palette blends and
 * Style transitions reach decals like every toy surface.
 *
 * ```text
 * colour  = texture.rgb · baseColor (the decal's `color`, a hex or a Palette Slot)
 * opacity = step(0.5, texture.a) · opacity          alpha-tested edges, then the fade
 * ```
 *
 * Draw state: transparent (three draws it after opaque geometry), no depth write, polygon offset
 * toward the camera (no z-fighting with the surface), `alphaTest` discards fully faded fragments,
 * receives shadows and casts none; the `floor` MRT channel keeps the surface's floor below.
 *
 * Loaded only with the lazy decal renderer.
 *
 * @module
 */

import { KEEPS_FLOOR_BELOW } from "../backend/materials/toy_lighting_model.ts";
import { defineToyLightingModel } from "../backend/materials/toy_lighting_model.ts";
import type { ToyMaterialUniforms } from "../backend/materials/toy_material_uniforms.ts";
import type { ToyThreeModule } from "../backend/materials/toy_three.ts";
import type { ToySharedUniforms } from "../backend/materials/toy_uniforms.ts";
import type {
  LightingModel,
  Material,
  MeshStandardNodeMaterial,
  Texture,
  TslUniform,
} from "../backend/three_types.ts";
import type { MaterialKeyParts } from "../materials/material_key.ts";

/** Texture alpha below which a decal texel is cut (alpha-tested edges). */
export const DECAL_ALPHA_CUTOFF = 0.5;
/** `polygonOffsetFactor` and `polygonOffsetUnits` of every decal (toward the camera). */
export const DECAL_POLYGON_OFFSET: Readonly<{ factor: -1; units: -4 }> = /* @__PURE__ */ Object
  .freeze({
    factor: -1,
    units: -4,
  });
/** `renderOrder` of a decal with `order` 0; `order` adds to it (overlapping decals). */
export const DECAL_RENDER_ORDER = 10;

/** The toy material cache members the renderer uses (`ToyMaterials`). */
export interface DecalToyMaterials {
  acquireEntry(parts: MaterialKeyParts): {
    readonly handle: { readonly material: Material; readonly uniforms: ToyMaterialUniforms };
  };
  release(material: Material): void;
}

/** One decal's material and the uniform its fade writes. */
export interface DecalMaterialHandle {
  readonly material: MeshStandardNodeMaterial;
  /** `decal.opacity × fade`, written every Frame. */
  readonly opacity: TslUniform<number>;
  dispose(): void;
}

/** Creates decal materials for one backend. */
export type DecalMaterialFactory = (
  map: Texture,
  uniforms: ToyMaterialUniforms,
  materialClass: "lite" | "full",
) => DecalMaterialHandle;

/** The decal material factory of one three module and shared uniform set (see the module doc). */
export function defineDecalMaterialFactory(
  three: ToyThreeModule,
  shared: ToySharedUniforms,
): DecalMaterialFactory {
  const ToyLightingModel = defineToyLightingModel(three, shared);
  const tsl = three.TSL;

  class DecalMaterial extends three.MeshStandardNodeMaterial {
    readonly #uniforms: ToyMaterialUniforms;
    readonly #materialClass: "lite" | "full";

    constructor(uniforms: ToyMaterialUniforms, materialClass: "lite" | "full") {
      super();
      this.#uniforms = uniforms;
      this.#materialClass = materialClass;
    }

    /** Called by NodeMaterial when it builds the shader. */
    setupLightingModel(): LightingModel {
      return new ToyLightingModel(this.#uniforms, this.#materialClass);
    }
  }

  return (map, uniforms, materialClass) => {
    const material = new DecalMaterial(uniforms, materialClass);
    const opacity = tsl.uniform(1);
    const sample = tsl.texture(map, tsl.uv());
    material.name = "toyart:decal";
    material.colorNode = tsl.vec4(sample.rgb.mul(uniforms.baseColor), 1);
    material.opacityNode = tsl.step(DECAL_ALPHA_CUTOFF, sample.w).mul(opacity);
    material.roughnessNode = uniforms.roughness;
    material.metalnessNode = uniforms.metalness;
    material.transparent = true;
    material.depthWrite = false;
    material.alphaTest = 0.001;
    material.polygonOffset = true;
    material.polygonOffsetFactor = DECAL_POLYGON_OFFSET.factor;
    material.polygonOffsetUnits = DECAL_POLYGON_OFFSET.units;
    material.side = three.FrontSide;
    material.userData[KEEPS_FLOOR_BELOW] = true;
    return { material, opacity, dispose: () => material.dispose() };
  };
}
