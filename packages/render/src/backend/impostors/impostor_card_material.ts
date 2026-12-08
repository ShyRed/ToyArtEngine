/**
 * The Impostor card material (REN-39; M21 contract §13): a camera-facing quad per instance that
 * shows the two atlas views nearest the view direction, blended (`impostorViews`, done here in the
 * vertex stage with the same arithmetic), and covers a pixel only where the views are opaque and
 * the pixel's ordered dither lies below the instance's fade (`impostorCardCovers`). Lighting is
 * baked into the atlas, so the material is unlit. Per-instance data are the attributes
 * {@link IMPOSTOR_CENTRE_ATTRIBUTE} and {@link IMPOSTOR_FADE_ATTRIBUTE}; the graph is the same for
 * every species (the atlas and radius are uniforms).
 *
 * @module
 */

import { IMPOSTOR_GRID } from "../../impostors/impostor_views.ts";
import type { Any } from "../grass/grass_material.ts";

/** Render-space centre of an instance (vec3). */
export const IMPOSTOR_CENTRE_ATTRIBUTE = "impostorCentre";
/** Card share 0 … 1 of an instance (float). */
export const IMPOSTOR_FADE_ATTRIBUTE = "impostorFade";

/** The 4 × 4 ordered dither levels (`impostorDither` × 16), row-major. */
const BAYER_4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** One species' card uniforms. */
export interface ImpostorCardUniforms {
  /** The species' atlas texture. */
  readonly atlas: Any;
  /** True when the atlas was rendered by the WebGPU backend (views stored top row first). */
  readonly topDown: boolean;
  /** Half the card's edge, m (the baked bounding sphere's radius). */
  readonly radius: Any;
}

/** The atlas cell (as `vec2(column, row)`) nearest grid position `g`, clamped to the grid. */
function cellOf(T: Any, g: Any): Any {
  return T.clamp(T.floor(g.add(0.5)), T.vec2(0, 0), T.vec2(IMPOSTOR_GRID - 1, IMPOSTOR_GRID - 1));
}

/** Creates one species' card material. */
export function createImpostorCardMaterial(three: Any, uniforms: ImpostorCardUniforms): Any {
  const T = three.TSL;
  const centre = T.attribute(IMPOSTOR_CENTRE_ATTRIBUTE, "vec3");
  const fade = T.attribute(IMPOSTOR_FADE_ATTRIBUTE, "float");
  const toCamera = T.normalize(T.cameraPosition.sub(centre));
  // Billboard basis of the baker's cameras: right = up × view, up' = view × right.
  const right = T.normalize(T.cross(T.vec3(0, 1, 0), toCamera));
  const up = T.cross(toCamera, right);
  const corner = T.positionGeometry.xy;
  const positionNode = centre.add(
    right.mul(corner.x).add(up.mul(corner.y)).mul(uniforms.radius),
  );
  // impostorViews: hemi-octahedral grid position of the view direction.
  const y = T.max(toCamera.y, 0);
  const sum = T.abs(toCamera.x).add(y).add(T.abs(toCamera.z));
  const p = T.vec2(toCamera.x, toCamera.z).div(T.max(sum, 1e-6));
  const g = T.vec2(p.x.add(p.y), p.x.sub(p.y)).mul(0.5).add(0.5).mul(IMPOSTOR_GRID).sub(0.5);
  const first = cellOf(T, g);
  const offset = g.sub(first);
  const alongX = T.abs(offset.x).greaterThanEqual(T.abs(offset.y));
  const stepX = T.select(offset.x.greaterThanEqual(0), T.float(1), T.float(-1));
  const stepZ = T.select(offset.y.greaterThanEqual(0), T.float(1), T.float(-1));
  const second = T.clamp(
    T.select(alongX, first.add(T.vec2(stepX, 0)), first.add(T.vec2(0, stepZ))),
    T.vec2(0, 0),
    T.vec2(IMPOSTOR_GRID - 1, IMPOSTOR_GRID - 1),
  );
  const rawBlend = T.min(T.select(alongX, T.abs(offset.x), T.abs(offset.y)), 0.5);
  const blend = T.select(T.distance(first, second).lessThan(0.5), T.float(0), rawBlend);
  const cellA = T.varying(first, "impostorCellA");
  const cellB = T.varying(second, "impostorCellB");
  const mixB = T.varying(blend, "impostorBlend");
  const fadeV = T.varying(fade, "impostorFadeV");
  // A WebGPU render target holds each view top row first; WebGL2 bottom row first.
  const v = uniforms.topDown ? corner.y.negate() : corner.y;
  const local = T.varying(T.vec2(corner.x, v).mul(0.5).add(0.5), "impostorUv");
  const sample = (cell: Any) => T.texture(uniforms.atlas, cell.add(local).div(IMPOSTOR_GRID));
  const color = T.mix(sample(cellA), sample(cellB), mixB);
  const pixel = T.floor(T.mod(T.screenCoordinate.xy, 4));
  const dither = T.uniformArray(BAYER_4, "float").element(pixel.y.mul(4).add(pixel.x).toInt())
    .div(16);
  const material = new three.MeshBasicNodeMaterial();
  material.positionNode = positionNode;
  material.colorNode = color.rgb;
  material.maskNode = color.a.greaterThan(0.5).and(dither.lessThan(fadeV));
  material.side = three.DoubleSide;
  material.name = "toyart:impostorCards";
  return material;
}
