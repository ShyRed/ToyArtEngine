/**
 * Structural types for the skinned, morphed and glTF part of three.js 0.187 that the M04 render
 * backend uses (`SkinnedMesh`, `Skeleton`, `Bone`, `KeyframeTrack`, `AnimationClip`, glTF results,
 * interleaved attributes), checked against the installed sources. Type-only plus one cast helper:
 * importing it never loads three.js (invariant 8).
 *
 * @module
 */

import type {
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  Mesh,
  Object3D,
  ThreeModule,
  Vector3,
} from "./three_types_core.ts";
import type { Material, Texture } from "./three_types_materials.ts";

/** `THREE.InterpolateDiscrete` (STEP). */
export const INTERPOLATE_DISCRETE = 2300;
/** `THREE.InterpolateLinear` (LINEAR). */
export const INTERPOLATE_LINEAR = 2301;

/** A keyframe track of a clip (times in s, values flattened per key). */
export interface KeyframeTrack {
  readonly name: string;
  readonly times: Float32Array;
  readonly values: Float32Array;
  getInterpolation(): number;
}

/** A named animation clip of a glTF Asset. */
export interface AnimationClip {
  readonly name: string;
  readonly duration: number;
  readonly tracks: readonly KeyframeTrack[];
}

/** Any typed array three stores attribute data in. */
export type AttributeArray =
  | Float32Array
  | Int8Array
  | Uint8Array
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array;

/** Any vertex attribute: plain or interleaved (the members the loaders read). */
export interface AnyAttribute {
  readonly count: number;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly isInterleavedBufferAttribute?: true;
  /** Plain attributes: the data. Interleaved ones: undefined (the data is in `data.array`). */
  readonly array?: AttributeArray;
  readonly data?: { readonly array: AttributeArray; readonly stride: number };
  readonly offset?: number;
  getX(index: number): number;
  getY(index: number): number;
  getZ(index: number): number;
  getComponent(index: number, component: number): number;
}

/** A geometry with any attribute, an index and morph attributes. */
export interface ModelGeometry extends BufferGeometry {
  readonly attributes: Record<string, AnyAttribute>;
  readonly morphAttributes: Record<string, AnyAttribute[]>;
  morphTargetsRelative: boolean;
  readonly index: AnyAttribute | null;
  getAttribute(name: string): BufferAttribute;
  hasAttribute(name: string): boolean;
  setIndex(index: AnyAttribute | null): this;
  clone(): ModelGeometry;
}

/** A bone of a skeleton (an Object3D with a name). */
export type Bone = Object3D & { readonly isBone: true };

/** `THREE.Skeleton`. */
export interface Skeleton {
  readonly bones: Bone[];
  readonly boneInverses: Matrix4[];
}

/** A mesh of a glTF scene (static or skinned), with optional morph targets. */
export interface ModelMesh extends Mesh {
  readonly isMesh: true;
  readonly isSkinnedMesh?: true;
  geometry: ModelGeometry;
  material: Material;
  morphTargetInfluences?: number[];
  morphTargetDictionary?: Record<string, number>;
}

/** `THREE.SkinnedMesh`. */
export interface SkinnedMesh extends ModelMesh {
  readonly isSkinnedMesh: true;
  readonly skeleton: Skeleton;
  readonly bindMatrix: Matrix4;
  readonly bindMatrixInverse: Matrix4;
  bind(skeleton: Skeleton, bindMatrix?: Matrix4): void;
  applyBoneTransform(index: number, target: Vector3): Vector3;
}

/** An Object3D whose subtree three walks (the scene graph members the model code uses). */
export interface TraversableObject extends Object3D {
  readonly parent: TraversableObject | null;
  traverse(callback: (object: Object3D) => void): void;
  clone(): TraversableObject;
}

/** `THREE.Matrix4` with the members bind positions use. */
export interface MutableMatrix4 extends Matrix4 {
  copy(matrix: Matrix4): this;
  invert(): this;
  multiply(matrix: Matrix4): this;
  multiplyMatrices(a: Matrix4, b: Matrix4): this;
}

/** `THREE.Vector3` with the members bind positions use. */
export interface MutableVector3 extends Vector3 {
  applyMatrix4(matrix: Matrix4): this;
}

/** What `GLTFLoader.parseAsync` resolves with (the members the mesh loader reads). */
export interface Gltf {
  readonly scene: TraversableObject;
  readonly animations: AnimationClip[];
  readonly parser: {
    readonly associations: Map<
      object,
      { readonly materials?: number; readonly textures?: number } | undefined
    >;
  };
}

/** A texture three can upload (the members the texture loader sets). */
export interface LoadedTexture extends Texture {
  flipY: boolean;
  generateMipmaps: boolean;
  minFilter: number;
  magFilter: number;
  readonly image?: { readonly width: number; readonly height: number } | null;
  readonly mipmaps?: readonly { readonly data: ArrayBufferView }[];
}

/** The three.js members the M04 model code uses beyond `ThreeModule`. */
export interface SkinningThreeMembers {
  readonly BufferAttribute: new (
    array: AttributeArray,
    itemSize: number,
    normalized?: boolean,
  ) => AnyAttribute & BufferAttribute;
  readonly SkinnedMesh: new (geometry: BufferGeometry, material: Material) => SkinnedMesh;
  readonly Vector3: new (x?: number, y?: number, z?: number) => MutableVector3;
  readonly Matrix4: new () => MutableMatrix4;
  readonly Texture: new (image?: unknown) => LoadedTexture;
  readonly SRGBColorSpace: string;
  readonly LinearSRGBColorSpace: string;
  readonly NoColorSpace: string;
  readonly LinearFilter: number;
  readonly LinearMipmapLinearFilter: number;
}

/** `ThreeModule` plus the members above. */
export type SkinningThreeModule = ThreeModule & SkinningThreeMembers;

/** The same module, typed with the extra members (they exist in three 0.187's `three/webgpu`). */
export function skinningThree(three: ThreeModule): SkinningThreeModule {
  return three as SkinningThreeModule;
}

/** True when `object` is a mesh (static or skinned). */
export function isModelMesh(object: Object3D): object is ModelMesh {
  return (object as Partial<ModelMesh>).isMesh === true;
}

/** True when `object` is a skinned mesh. */
export function isSkinnedMesh(object: Object3D): object is SkinnedMesh {
  return (object as Partial<SkinnedMesh>).isSkinnedMesh === true;
}
