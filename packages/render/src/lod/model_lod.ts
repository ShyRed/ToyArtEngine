/**
 * Per-Frame LOD selection of drawn glTF models (REN-19, M13 contract §10.2): for every model
 * instance with LOD groups, the bounding sphere of its bounds (centre and half diagonal, scaled by
 * the root's world matrix) is projected with the active camera, scaled by `drawDistanceScale`, and
 * {@link selectLodLevel} picks the level; a change toggles `visible` of the group nodes only (no
 * new render object). Allocation-free; three-free (structural types).
 *
 * @module
 */

import { applyLodLevel, type LodState } from "./lod_groups.ts";
import { projectedScreenFraction, selectLodLevel } from "./lod_selection.ts";

/** A 4 × 4 column-major matrix as three stores it. */
interface MatrixView {
  readonly elements: ArrayLike<number>;
}

/** What LOD reads of the camera of the Frame (three's Perspective- or OrthographicCamera). */
export interface LodCamera {
  readonly matrixWorld: MatrixView;
  readonly projectionMatrix: MatrixView;
}

/** What LOD reads of a model slot (`ModelSlot` satisfies it). */
export interface LodModelSlot {
  readonly object: { readonly matrixWorld: MatrixView };
  readonly bounds: {
    readonly min: { readonly x: number; readonly y: number; readonly z: number };
    readonly max: { readonly x: number; readonly y: number; readonly z: number };
  };
  readonly instance: { readonly lod: LodState } | null;
}

/**
 * Updates the LOD level of every slot's instance; returns how many changed level. `meshLodBias`
 * (M18 §11, the Quality Preset's; default 0) makes every level that many levels coarser.
 */
export function updateModelLods(
  slots: readonly LodModelSlot[],
  camera: LodCamera,
  drawDistanceScale: number,
  meshLodBias = 0,
): number {
  const c = camera.matrixWorld.elements;
  const p = camera.projectionMatrix.elements;
  const orthographic = p[15] === 1;
  let changed = 0;
  for (let index = 0; index < slots.length; index++) {
    const slot = slots[index];
    const lod = slot.instance?.lod;
    if (lod === undefined || lod.groups.length === 0) continue;
    const m = slot.object.matrixWorld.elements;
    const { min, max } = slot.bounds;
    const cx = (min.x + max.x) / 2, cy = (min.y + max.y) / 2, cz = (min.z + max.z) / 2;
    // The bounds centre in render space: the root's world matrix applied to it.
    const wx = m[0] * cx + m[4] * cy + m[8] * cz + m[12];
    const wy = m[1] * cx + m[5] * cy + m[9] * cz + m[13];
    const wz = m[2] * cx + m[6] * cy + m[10] * cz + m[14];
    const scale = Math.max(
      Math.hypot(m[0], m[1], m[2]),
      Math.hypot(m[4], m[5], m[6]),
      Math.hypot(m[8], m[9], m[10]),
    );
    const radius = 0.5 * Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z) * scale;
    const distance = Math.hypot(wx - c[12], wy - c[13], wz - c[14]);
    const fraction = projectedScreenFraction(radius, distance, p[5], orthographic) *
      drawDistanceScale;
    const level = selectLodLevel(lod.level, fraction, meshLodBias);
    if (level === lod.level) continue;
    lod.level = level;
    applyLodLevel(lod.groups, level);
    changed++;
  }
  return changed;
}
