/**
 * `toyBindPosition` (M04 §12.4): every model geometry carries the bind-pose vertex position in
 * meters, in model-root space, mapped into the model's unit box `(p − boundsCenter) / boundsSize`,
 * so the toy graphs' height gradient and detail patterns stick to skinned and quantized meshes.
 *
 * - Skinned meshes: `quantize()` folds dequantization into the inverse bind matrices, so the raw
 *   attribute is in quantized-volume units. With the skeleton in its rest pose (rest = bind, an
 *   importer rule), `p = skinnedMesh.applyBoneTransform(i, v)` followed by the mesh's matrix
 *   relative to the model root.
 * - Static meshes: `p` = the node's matrix relative to the model root × the attribute value.
 *
 * Computed once per Asset by the `mesh` loader, before any animation runs. The cached unit
 * geometries of `mesh` Entities get {@link addUnitBindPositions} (their position already is the
 * unit box), so one graph serves both.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import {
  neutralToyDetail,
  TOY_BIND_POSITION_ATTRIBUTE,
  TOY_DETAIL_ATTRIBUTE,
} from "../materials/toy_attributes.ts";
import type { BufferGeometry, ThreeModule } from "../three_types.ts";
import {
  type AnyAttribute,
  isModelMesh,
  isSkinnedMesh,
  type ModelGeometry,
  type ModelMesh,
  type MutableMatrix4,
  type MutableVector3,
  skinningThree,
  type TraversableObject,
} from "../three_types_skinning.ts";

/** Axis-aligned bounds in model-root meters. */
export interface ModelBounds {
  readonly min: Readonly<Vec3>;
  readonly max: Readonly<Vec3>;
}

/** Smallest bounds extent the unit-box mapping divides by (flat models, a quad rug). */
const MIN_EXTENT_M = 1e-6;

/**
 * Adds `toyBindPosition` to every mesh geometry under `root` (the loaded glTF scene). A geometry
 * shared by two meshes is cloned for the second, so each mapping matches its node. Without
 * `bounds`, the bounds of the computed positions are used. Returns the bounds used.
 */
export function addBindPositions(
  three: ThreeModule,
  root: TraversableObject,
  bounds: ModelBounds | undefined,
): ModelBounds {
  const t = skinningThree(three);
  root.updateMatrixWorld(true);
  const rootInverse = new t.Matrix4().copy(root.matrixWorld).invert();
  const meshes: ModelMesh[] = [];
  root.traverse((object) => {
    if (isModelMesh(object)) meshes.push(object);
  });
  const seen = new Set<ModelGeometry>();
  const positions: Float32Array[] = [];
  for (const mesh of meshes) {
    if (seen.has(mesh.geometry)) mesh.geometry = mesh.geometry.clone();
    seen.add(mesh.geometry);
    const relative = new t.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld);
    positions.push(rootSpacePositions(three, mesh, relative));
  }
  const used = bounds ?? boundsOf(positions);
  meshes.forEach((mesh, index) => {
    const unit = toUnitBox(positions[index], used);
    mesh.geometry.setAttribute(TOY_BIND_POSITION_ATTRIBUTE, new t.BufferAttribute(unit, 3));
    const count = unit.length / 3;
    mesh.geometry.setAttribute(
      TOY_DETAIL_ATTRIBUTE,
      new t.BufferAttribute(neutralToyDetail(count), 4),
    );
  });
  return used;
}

/** Bind-pose positions of one mesh in model-root meters (3 floats per vertex). */
function rootSpacePositions(
  three: ThreeModule,
  mesh: ModelMesh,
  relative: MutableMatrix4,
): Float32Array {
  const t = skinningThree(three);
  const position = mesh.geometry.attributes.position as AnyAttribute;
  const out = new Float32Array(position.count * 3);
  const vertex = new t.Vector3() as MutableVector3;
  const skinned = isSkinnedMesh(mesh) && mesh.geometry.attributes.skinIndex !== undefined;
  for (let index = 0; index < position.count; index++) {
    vertex.set(position.getX(index), position.getY(index), position.getZ(index));
    if (skinned) mesh.applyBoneTransform(index, vertex);
    vertex.applyMatrix4(relative);
    out[index * 3] = vertex.x;
    out[index * 3 + 1] = vertex.y;
    out[index * 3 + 2] = vertex.z;
  }
  return out;
}

/** The bounds of every position list. */
function boundsOf(lists: readonly Float32Array[]): ModelBounds {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const list of lists) {
    for (let index = 0; index < list.length; index += 3) {
      min.x = Math.min(min.x, list[index]);
      min.y = Math.min(min.y, list[index + 1]);
      min.z = Math.min(min.z, list[index + 2]);
      max.x = Math.max(max.x, list[index]);
      max.y = Math.max(max.y, list[index + 1]);
      max.z = Math.max(max.z, list[index + 2]);
    }
  }
  if (!Number.isFinite(min.x)) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  return { min, max };
}

/** Maps root-space meters into the unit box of `bounds` (in place on a copy). */
export function toUnitBox(positions: Float32Array, bounds: ModelBounds): Float32Array {
  const { min, max } = bounds;
  const cx = (min.x + max.x) / 2;
  const cy = (min.y + max.y) / 2;
  const cz = (min.z + max.z) / 2;
  const sx = Math.max(max.x - min.x, MIN_EXTENT_M);
  const sy = Math.max(max.y - min.y, MIN_EXTENT_M);
  const sz = Math.max(max.z - min.z, MIN_EXTENT_M);
  const out = new Float32Array(positions.length);
  for (let index = 0; index < positions.length; index += 3) {
    out[index] = (positions[index] - cx) / sx;
    out[index + 1] = (positions[index + 1] - cy) / sy;
    out[index + 2] = (positions[index + 2] - cz) / sz;
  }
  return out;
}

/**
 * Adds `toyBindPosition` to a cached unit geometry of a `mesh` Entity: a copy of its position,
 * which already is the unit box. Returns the geometry.
 */
export function addUnitBindPositions<G extends BufferGeometry>(three: ThreeModule, geometry: G): G {
  const t = skinningThree(three);
  const position = (geometry as unknown as ModelGeometry).attributes.position as AnyAttribute;
  const out = new Float32Array(position.count * 3);
  for (let index = 0; index < position.count; index++) {
    out[index * 3] = position.getX(index);
    out[index * 3 + 1] = position.getY(index);
    out[index * 3 + 2] = position.getZ(index);
  }
  geometry.setAttribute(TOY_BIND_POSITION_ATTRIBUTE, new t.BufferAttribute(out, 3));
  geometry.setAttribute(
    TOY_DETAIL_ATTRIBUTE,
    new t.BufferAttribute(neutralToyDetail(position.count), 4),
  );
  return geometry;
}
