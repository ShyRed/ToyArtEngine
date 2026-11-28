/**
 * Morph attribute de-interleaving (AST-03, M04 §12.2, VERIFIED §0.1): the Meshopt importer stores
 * morph targets as interleaved, normalized `Int16Array`s, which three 0.187's WebGPU morph path
 * ignores (the model never deforms). Every `InterleavedBufferAttribute` in a geometry's
 * `morphAttributes` is therefore copied once per Asset into a plain `BufferAttribute` of the same
 * array type, item size and `normalized` flag. Hulls share the converted arrays (§12.5).
 *
 * @module
 */

import type { ThreeModule } from "../three_types.ts";
import {
  type AnyAttribute,
  type AttributeArray,
  isModelMesh,
  type ModelGeometry,
  skinningThree,
  type TraversableObject,
} from "../three_types_skinning.ts";

/** A typed array constructor three attributes use. */
type ArrayConstructorOf = new (length: number) => AttributeArray;

/** A plain copy of an interleaved attribute (same array type, item size and `normalized`). */
export function deinterleaveAttribute(three: ThreeModule, attribute: AnyAttribute): AnyAttribute {
  const data = attribute.data;
  if (attribute.isInterleavedBufferAttribute !== true || data === undefined) return attribute;
  const source = data.array;
  const size = attribute.itemSize;
  const out = new (source.constructor as ArrayConstructorOf)(attribute.count * size);
  const stride = data.stride;
  const offset = attribute.offset ?? 0;
  for (let index = 0; index < attribute.count; index++) {
    const from = index * stride + offset;
    for (let component = 0; component < size; component++) {
      out[index * size + component] = source[from + component];
    }
  }
  return new (skinningThree(three).BufferAttribute)(out, size, attribute.normalized);
}

/** De-interleaves every morph attribute of one geometry in place; returns how many it copied. */
export function deinterleaveGeometryMorphs(three: ThreeModule, geometry: ModelGeometry): number {
  let copied = 0;
  for (const list of Object.values(geometry.morphAttributes)) {
    for (let index = 0; index < list.length; index++) {
      if (list[index].isInterleavedBufferAttribute !== true) continue;
      list[index] = deinterleaveAttribute(three, list[index]);
      copied++;
    }
  }
  return copied;
}

/** De-interleaves the morph attributes of every mesh under `root`; returns how many it copied. */
export function deinterleaveMorphAttributes(three: ThreeModule, root: TraversableObject): number {
  const geometries = new Set<ModelGeometry>();
  root.traverse((object) => {
    if (isModelMesh(object)) geometries.add(object.geometry);
  });
  let copied = 0;
  for (const geometry of geometries) copied += deinterleaveGeometryMorphs(three, geometry);
  return copied;
}
