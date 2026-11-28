/**
 * Smoothed outline normals (REN-09, M03 contract §7.1): the `outlineNormal` attribute every cached
 * geometry carries, the average of the normals of all coincident vertices, so a hull extruded along
 * it has no cracks at hard edges (box corners, cylinder rims, cutout walls).
 *
 * Attributes are read through `getX/getY/getZ` (M04 §0.1): imported glTF meshes store position and
 * normal as interleaved, normalized `Int16Array`s, whose raw `.array` is neither tightly packed
 * nor in float units.
 *
 * @module
 */

import type { BufferGeometry, ThreeModule } from "../three_types.ts";
import type { IndexedGeometry } from "../materials/toy_three.ts";
import { toyThree } from "../materials/toy_three.ts";

/** The attribute name the hull graph reads. */
export const OUTLINE_NORMAL_ATTRIBUTE = "outlineNormal";

/** Positions closer than this (in geometry units) count as the same vertex. */
const WELD_EPSILON = 1e-4;

/**
 * Averages the normals of coincident vertices: `out[i]` is the normalized sum of the normals of
 * every vertex within {@link WELD_EPSILON} of vertex `i` (3 floats per vertex). A sum of zero (two
 * exactly opposite faces) keeps the vertex's own normal. Pure.
 */
export function smoothNormals(
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
  out: Float32Array,
): Float32Array {
  const count = Math.floor(positions.length / 3);
  const groups = new Map<string, number[]>();
  for (let vertex = 0; vertex < count; vertex++) {
    const key = weldKey(positions, vertex);
    let group = groups.get(key);
    if (group === undefined) {
      group = [];
      groups.set(key, group);
    }
    group.push(vertex);
  }
  for (const group of groups.values()) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const vertex of group) {
      x += normals[vertex * 3];
      y += normals[vertex * 3 + 1];
      z += normals[vertex * 3 + 2];
    }
    const length = Math.hypot(x, y, z);
    for (const vertex of group) {
      if (length > 1e-6) {
        out[vertex * 3] = x / length;
        out[vertex * 3 + 1] = y / length;
        out[vertex * 3 + 2] = z / length;
      } else {
        out[vertex * 3] = normals[vertex * 3];
        out[vertex * 3 + 1] = normals[vertex * 3 + 1];
        out[vertex * 3 + 2] = normals[vertex * 3 + 2];
      }
    }
  }
  return out;
}

function weldKey(positions: ArrayLike<number>, vertex: number): string {
  const q = (value: number) => Math.round(value / WELD_EPSILON);
  return `${q(positions[vertex * 3])},${q(positions[vertex * 3 + 1])},${
    q(positions[vertex * 3 + 2])
  }`;
}

/** The vertex values of an attribute as packed floats, read through `getX/getY/getZ`. */
export function readVec3Attribute(attribute: {
  readonly count: number;
  getX(index: number): number;
  getY(index: number): number;
  getZ(index: number): number;
}): Float32Array {
  const out = new Float32Array(attribute.count * 3);
  for (let index = 0; index < attribute.count; index++) {
    out[index * 3] = attribute.getX(index);
    out[index * 3 + 1] = attribute.getY(index);
    out[index * 3 + 2] = attribute.getZ(index);
  }
  return out;
}

/** Adds (or replaces) the `outlineNormal` attribute of a geometry from its position and normal. */
export function addOutlineNormals<G extends BufferGeometry>(three: ThreeModule, geometry: G): G {
  const indexed = geometry as unknown as IndexedGeometry;
  const position = indexed.getAttribute("position");
  const normal = indexed.getAttribute("normal");
  const out = new Float32Array(position.count * 3);
  smoothNormals(readVec3Attribute(position), readVec3Attribute(normal), out);
  indexed.setAttribute(OUTLINE_NORMAL_ATTRIBUTE, new (toyThree(three).BufferAttribute)(out, 3));
  return geometry;
}
