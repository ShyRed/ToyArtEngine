/**
 * The inverted-hull outline material (REN-09, M03 contract §7.1): `MeshBasicNodeMaterial`, back
 * faces, transparent, no depth write, extruded in clip space along the smoothed `outlineNormal`:
 *
 *   px   = max(widthPx · widthScale · viewportHeight / 1080, 1)
 *   clip.xy += normalize(nClip.xy) · px · (2 / viewportHeight) · vec2(viewportHeight / viewportWidth, 1) · clip.w
 *
 * so the outline has a constant screen width, scaled from the 1080 p reference with a 1 px floor.
 * Every cache-keyed property is fixed at creation (`alphaTest` 0.001 discards a hull whose opacity
 * is below it); color, opacity and width are uniforms, and a hull at opacity below 0.001 also
 * collapses its extrusion. Style never toggles `visible` on a hull (U1).
 *
 * The skinned variant (M04 §12.5) extrudes along `normalLocal` instead: a skinned hull's geometry
 * stores the smoothed outline normal as its `normal`, which three skins with the bones, so the
 * outline stays closed when the model bends (`skinned_hulls.ts`).
 *
 * @module
 */

import { OUTLINE_MIN_OPACITY, OUTLINE_REFERENCE_HEIGHT } from "../../outline/outline_params.ts";
import type { Color, ThreeModule, TslNode, TslUniform } from "../three_types.ts";
import type { MeshBasicNodeMaterial } from "../three_types_materials.ts";
import { toyThree } from "../materials/toy_three.ts";
import { OUTLINE_NORMAL_ATTRIBUTE } from "./smooth_normals.ts";
import { hiddenClip } from "../materials/owner_state_term.ts";

/** A hull material and its uniforms. */
export interface HullMaterialHandle {
  readonly material: MeshBasicNodeMaterial;
  /** Linear sRGB outline color. */
  readonly color: TslUniform<Color>;
  readonly opacity: TslUniform<number>;
  /**
   * Since M18 (§13.5): multiplies the shared width for this material's hulls
   * (`renderer.accessibility.outlineScale` for gameplay roles, else 1).
   */
  readonly widthScale: TslUniform<number>;
}

/**
 * Creates hull materials sharing one width uniform (`outline.widthPx`, at 1080 p); `skinned`
 * selects the variant for skinned hulls (default false). `ownerState` (since M23 §4.4, default
 * false) builds the variant for a hull over a `generatedInstanced` geometry: it reads the
 * instance's hidden flag and draws nothing for a hidden Owner Batch instance (`hiddenClip`).
 */
export type HullMaterialFactory = (skinned?: boolean, ownerState?: boolean) => HullMaterialHandle;

/** Defines the hull materials of one backend; `widthPx` is shared by every hull. */
export function defineHullMaterialFactory(
  three: ThreeModule,
  widthPx: TslUniform<number>,
): HullMaterialFactory {
  const toy = toyThree(three);
  const tsl = three.TSL;
  const {
    attribute,
    cameraProjectionMatrix,
    cameraViewMatrix,
    length,
    max,
    modelNormalMatrix,
    modelViewMatrix,
    normalLocal,
    positionLocal,
    screenSize,
    step,
    vec2,
    vec4,
  } = tsl;

  const extrudedClip = (opacity: TslNode, widthScale: TslNode, skinned: boolean): TslNode => {
    const clip = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(positionLocal, 1));
    const normal = skinned ? normalLocal : attribute(OUTLINE_NORMAL_ATTRIBUTE, "vec3");
    const worldNormal = modelNormalMatrix.mul(normal);
    const viewNormal = cameraViewMatrix.mul(vec4(worldNormal, 0));
    const clipNormal = cameraProjectionMatrix.mul(vec4(viewNormal.xyz, 0)).xy;
    const direction = clipNormal.div(max(length(clipNormal), 1e-6));
    const height = screenSize.y;
    const px = max(widthPx.mul(widthScale).mul(height).div(OUTLINE_REFERENCE_HEIGHT), 1);
    const offset = direction
      .mul(vec2(height.div(screenSize.x), 1))
      .mul(px.mul(2).div(height))
      .mul(clip.w)
      .mul(step(OUTLINE_MIN_OPACITY, opacity));
    return vec4(clip.xy.add(offset), clip.zw);
  };

  return (skinned = false, ownerState = false) => {
    const material = new toy.MeshBasicNodeMaterial();
    const color = tsl.uniform(new three.Color("#3b3552"));
    const opacity = tsl.uniform(0);
    const widthScale = tsl.uniform(1);
    material.side = toy.BackSide;
    material.transparent = true;
    material.depthWrite = false;
    material.alphaTest = OUTLINE_MIN_OPACITY;
    material.fog = true;
    material.colorNode = color;
    material.opacityNode = opacity;
    const clip = extrudedClip(opacity, widthScale, skinned);
    material.vertexNode = ownerState ? hiddenClip(tsl, clip) : clip;
    return { material, color, opacity, widthScale };
  };
}
