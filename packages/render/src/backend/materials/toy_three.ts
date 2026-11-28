/**
 * The three.js 0.187 module members the toy materials, outline hulls and blob shadows use beyond
 * `ThreeModule` (checked against the installed sources). Type-only plus one cast helper, so
 * importing it never loads three.js.
 *
 * @module
 */

import type {
  BufferAttribute,
  BufferGeometry,
  LightShadow,
  Mesh,
  OrthographicCamera,
  ThreeModule,
} from "../three_types_core.ts";
import type { Material, MeshBasicNodeMaterial } from "../three_types_materials.ts";

/** `THREE.Matrix4` (the members instanced writes use). */
export interface Matrix4 {
  readonly elements: Float32Array | number[];
  compose(position: unknown, quaternion: unknown, scale: unknown): this;
}

/** `THREE.InstancedBufferAttribute`. */
export interface InstancedBufferAttribute extends BufferAttribute {
  readonly itemSize: number;
}

/** `THREE.InstancedMesh`. */
export interface InstancedMesh extends Mesh {
  count: number;
  readonly instanceMatrix: InstancedBufferAttribute;
  dispose(): void;
}

/** Geometry members the outline code reads (any attribute name, index). */
export interface IndexedGeometry extends BufferGeometry {
  readonly index: { readonly count: number; getX(index: number): number } | null;
  getAttribute(name: string): BufferAttribute;
  hasAttribute(name: string): boolean;
}

/** A light shadow with the reference-uniform intensity (three 0.187 `LightShadow.intensity`). */
export interface ShadowWithIntensity extends LightShadow<OrthographicCamera> {
  intensity: number;
}

/** The extra members. */
export interface ToyThreeMembers {
  readonly MeshBasicNodeMaterial: new () => MeshBasicNodeMaterial;
  readonly InstancedMesh: new (
    geometry: BufferGeometry,
    material: Material,
    count: number,
  ) => InstancedMesh;
  readonly InstancedBufferAttribute: new (
    array: Float32Array,
    itemSize: number,
  ) => InstancedBufferAttribute;
  readonly BufferAttribute: new (array: Float32Array, itemSize: number) => BufferAttribute;
  readonly CircleGeometry: new (radius: number, segments: number) => BufferGeometry;
  readonly Matrix4: new () => Matrix4;
  readonly FrontSide: number;
  readonly BackSide: number;
  readonly DoubleSide: number;
}

/** `ThreeModule` plus the members above. */
export type ToyThreeModule = ThreeModule & ToyThreeMembers;

/** The same module, typed with the extra members (they exist in three 0.187's `three/webgpu`). */
export function toyThree(three: ThreeModule): ToyThreeModule {
  return three as ToyThreeModule;
}
