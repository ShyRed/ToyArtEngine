/**
 * The Face Decal material (M21 contract §15.4): an unlit node material that samples one cell of a
 * figure's face atlas. The cell index is a **per-object uniform** read from the decal mesh's
 * `userData[FACE_CELL_KEY]`, so an expression swap writes one number and never rebuilds the
 * material. The atlas masks are composed as: ink (R) in the face colour, blush (B) in a soft pink,
 * highlight (G) in white, coverage (A) cut out at 0.5.
 *
 * One material per (face atlas, ink), shared by every figure drawing them (`figure_models.ts`), so
 * a figure spawned in play, or rebuilt after a Quality switch, with a face already drawn builds no
 * node material. Every face material has the same graph shape, so they share one pipeline.
 *
 * @module
 */

import { FACE_ATLAS_COLUMNS, FACE_ATLAS_ROWS } from "@toyart/procgen";
import type { MeshBasicNodeMaterial, TslUniform } from "../three_types_materials.ts";
import type { Texture, ThreeModule } from "../three_types.ts";
import { figureThree } from "./figure_three.ts";

/** The blush colour (linear-ish sRGB hex; TUNED). */
const BLUSH = "#F29A9A";
/** Keeps samples inside a cell (no bleeding from the neighbour cell under linear filtering). */
const CELL_INSET = 0.02;

/** `userData` key of a Face Decal mesh: the atlas cell it draws (0–6, `faceAtlasCell`). */
export const FACE_CELL_KEY = "toyFaceCell";

/** What three's per-object node update hands the cell uniform's callback. */
interface ObjectFrame {
  readonly object?: unknown;
}

/** The atlas cell a drawn Face Decal shows (0 when unset). Allocation-free. */
export function objectFaceCell(frame: ObjectFrame): number {
  const object = frame.object as { readonly userData?: Record<string, unknown> } | null;
  const value = object?.userData?.[FACE_CELL_KEY];
  return typeof value === "number" ? value : 0;
}

/** Builds the face material over `atlas`, with ink in `inkHex` ("#RRGGBB", sRGB). */
export function createFaceMaterial(
  three: ThreeModule,
  atlas: Texture,
  inkHex: string,
): MeshBasicNodeMaterial {
  const t = figureThree(three);
  const tsl = three.TSL;
  const cell = (tsl.uniform(0) as TslUniform<number>).onObjectUpdate(objectFaceCell);
  const column = cell.sub(tsl.floor(cell.div(FACE_ATLAS_COLUMNS)).mul(FACE_ATLAS_COLUMNS));
  const row = tsl.floor(cell.div(FACE_ATLAS_COLUMNS));
  const local = tsl.uv().clamp(CELL_INSET, 1 - CELL_INSET);
  const atlasUv = local.add(tsl.vec2(column, row)).div(
    tsl.vec2(FACE_ATLAS_COLUMNS, FACE_ATLAS_ROWS),
  );
  const masks = tsl.texture(atlas, atlasUv);
  const ink = tsl.uniform(new t.Color(inkHex));
  const blush = tsl.uniform(new t.Color(BLUSH));
  const inked = tsl.mix(blush, ink, masks.x);
  const highlighted = tsl.mix(inked, tsl.vec3(1, 1, 1), masks.y);
  const material = new t.MeshBasicNodeMaterial();
  material.name = "toy-figure-face";
  material.colorNode = tsl.vec4(highlighted, 1);
  material.opacityNode = masks.w;
  material.alphaTest = 0.5;
  material.transparent = false;
  material.toneMapped = true;
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -1;
  return material;
}
