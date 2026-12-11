/**
 * Types for the extra three.js 0.187 members the particle, Paper Cutout and felt tuft renderables
 * use: instancing, indexed and grouped geometry, `ShapeUtils`, and the TSL nodes of
 * the particle and tuft vertex stages. Checked against the installed sources (`three/webgpu`
 * exports all of them). Type-only: importing it never loads three.js (invariant 8).
 *
 * The shared `three_types*.ts` files describe the members the rest of the backend touches; these
 * extend them without editing them, and {@link withExtras} views a loaded module through both.
 *
 * @module
 */

import type {
  BufferAttribute,
  BufferGeometry,
  Material,
  Mesh,
  ThreeModule,
  Tsl,
  TslInput,
  TslNode,
  Vector2,
} from "../three_types.ts";

/** `THREE.InstancedBufferAttribute`: one item per instance. */
export interface InstancedBufferAttribute extends BufferAttribute {
  readonly isInstancedBufferAttribute: true;
  readonly itemSize: number;
  /** Element ranges uploaded at the next `needsUpdate` (the backend clears them after the upload). */
  readonly updateRanges: { start: number; count: number }[];
}

/** `THREE.InstancedInterleavedBuffer`: one record of `stride` floats per instance. */
export interface InstancedInterleavedBuffer {
  readonly isInstancedInterleavedBuffer: true;
  readonly array: Float32Array;
  readonly stride: number;
  /** Element ranges uploaded at the next `needsUpdate` (the backend clears them after the upload). */
  readonly updateRanges: { start: number; count: number }[];
  needsUpdate: boolean;
  setUsage(usage: number): this;
}

/** `THREE.InterleavedBufferAttribute`: a named view of `itemSize` floats at `offset` in a record. */
export interface InterleavedBufferAttribute
  extends Omit<BufferAttribute, "setUsage" | "addUpdateRange" | "needsUpdate"> {
  readonly isInterleavedBufferAttribute: true;
  readonly data: InstancedInterleavedBuffer;
  readonly itemSize: number;
  readonly offset: number;
}

/** `BufferGeometry` with the indexed, grouped and named-attribute members. */
export interface ExtraBufferGeometry extends BufferGeometry {
  setIndex(index: number[]): this;
  addGroup(start: number, count: number, materialIndex: number): void;
  getAttribute(name: string): BufferAttribute;
  boundingSphere: { radius: number } | null;
  clone(): ExtraBufferGeometry;
}

/** A mesh whose geometry has groups, drawn with one material per group. */
export interface MultiMaterialMesh extends Omit<Mesh, "material" | "geometry"> {
  geometry: ExtraBufferGeometry;
  material: Material[];
}

/** `THREE.InstancedMesh`: draws `count` instances of its geometry in one draw call. */
export interface InstancedMesh extends Omit<Mesh, "geometry"> {
  readonly isInstancedMesh: true;
  geometry: ExtraBufferGeometry;
  /** Instances drawn: [0, count). Changing it rebuilds nothing (not in the render-object key). */
  count: number;
  instanceColor: InstancedBufferAttribute | null;
  readonly instanceMatrix: InstancedBufferAttribute;
  setMatrixAt(index: number, matrix: Matrix4): void;
  /** The sphere over every instance (null until computed). */
  boundingSphere:
    | {
      readonly center: { readonly x: number; readonly y: number; readonly z: number };
      radius: number;
    }
    | null;
  computeBoundingSphere(): void;
  dispose(): this;
}

/** `THREE.Matrix4` (instance matrices of the felt tufts). */
export interface Matrix4 {
  compose(position: Vec3Like, quaternion: QuatLike, scale: Vec3Like): this;
}

/** `x, y, z` object (`Vector3` compatible). */
export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** `x, y, z, w` object (`Quaternion` compatible). */
export interface QuatLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** The TSL members the particle and tuft vertex stages use on top of the shared `Tsl`. */
export interface ExtraTsl extends Tsl {
  /** A named geometry attribute (instanced attributes step per instance on both backends). */
  attribute(name: string, type: "float" | "vec2" | "vec3" | "vec4"): TslNode & ExtraNode;
  vec4(x: TslInput, y?: TslInput, z?: TslInput, w?: TslInput): TslNode & ExtraNode;
  exp(value: TslInput): TslNode & ExtraNode;
  sin(value: TslInput): TslNode & ExtraNode;
  cos(value: TslInput): TslNode & ExtraNode;
  cross(a: TslInput, b: TslInput): TslNode & ExtraNode;
  /** 0 when x < edge, else 1. */
  step(edge: TslInput, x: TslInput): TslNode & ExtraNode;
  min(a: TslInput, b: TslInput): TslNode & ExtraNode;
  /** A value computed in the vertex stage and interpolated to the fragment stage. */
  varying(node: TslNode, name?: string): TslNode & ExtraNode;
  readonly positionGeometry: TslNode & ExtraNode;
  /** The geometry's `normal` attribute (object space, before any vertex stage). */
  readonly normalGeometry: TslNode & ExtraNode;
  /** An object-space direction in view space (model normal matrix, then the view matrix). */
  transformNormalToView(normal: TslNode): TslNode & ExtraNode;
  /** `vector` negated on back faces of double-sided (and every face of back-side) materials. */
  negateOnBackSide(vector: TslNode): TslNode & ExtraNode;
  /** The vertex position after instancing (`instanceMatrix` applied), object space. */
  readonly positionLocal: TslNode & ExtraNode;
}

/** Node members beyond the shared `TslNode`. */
export interface ExtraNode {
  readonly w: TslNode & ExtraNode;
  readonly xyz: TslNode & ExtraNode;
  readonly xz: TslNode & ExtraNode;
}

/** The module members beyond the shared `ThreeModule`. */
export interface ThreeExtras {
  readonly TSL: ExtraTsl;
  readonly BufferGeometry: new () => ExtraBufferGeometry;
  readonly InstancedBufferAttribute: new (
    array: Float32Array,
    itemSize: number,
  ) => InstancedBufferAttribute;
  readonly InstancedMesh: new (
    geometry: BufferGeometry,
    material: Material,
    count: number,
  ) => InstancedMesh;
  readonly InstancedInterleavedBuffer: new (
    array: Float32Array,
    stride: number,
  ) => InstancedInterleavedBuffer;
  readonly InterleavedBufferAttribute: new (
    buffer: InstancedInterleavedBuffer,
    itemSize: number,
    offset: number,
  ) => InterleavedBufferAttribute;
  readonly Mesh: new (geometry: BufferGeometry, material: Material | Material[]) => Mesh;
  readonly Matrix4: new () => Matrix4;
  readonly ShapeUtils: {
    /** Ear-clipping triangulation; mutates the contour (pass a copy). Index triples into it. */
    triangulateShape(contour: Vector2[], holes: Vector2[][]): number[][];
  };
}

/** The loaded module seen with the extra members (all present in three 0.187's `three/webgpu`). */
export type ThreeWithExtras = Omit<ThreeModule, keyof ThreeExtras> & ThreeExtras;

/** Views a loaded three.js module with the extra members. */
export function withExtras(three: ThreeModule): ThreeWithExtras {
  return three as unknown as ThreeWithExtras;
}
