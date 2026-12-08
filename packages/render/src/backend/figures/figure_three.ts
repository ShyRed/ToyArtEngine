/**
 * Structural types for the three.js members the Toy Figure code uses beyond the M04 skinning
 * types (`Bone`, `Skeleton`, `Group`, `DataTexture`, `MeshBasicNodeMaterial`), all exported by
 * three 0.187's `three/webgpu`. Type-only plus one cast helper: importing it never loads three.js.
 *
 * @module
 */

import type { MeshBasicNodeMaterial } from "../three_types_materials.ts";
import type { Matrix4, ThreeModule } from "../three_types.ts";
import {
  type Bone,
  type LoadedTexture,
  type Skeleton,
  skinningThree,
  type SkinningThreeModule,
  type TraversableObject,
} from "../three_types_skinning.ts";

/** A bone under construction (position writable). */
export type FigureBoneObject = Bone & {
  readonly position: { set(x: number, y: number, z: number): unknown };
  add(child: FigureBoneObject | TraversableObject): unknown;
};

/** `THREE.DataTexture` with the members the face atlas sets. */
export interface FigureDataTexture extends LoadedTexture {
  needsUpdate: boolean;
  wrapS: number;
  wrapT: number;
  dispose(): void;
}

/** `THREE.Group` as the figure scene uses it. */
export type FigureGroup = TraversableObject & { add(...objects: unknown[]): unknown };

/** The three.js constructors the figure code uses. */
export type FigureThreeModule = SkinningThreeModule & {
  readonly Bone: new () => FigureBoneObject;
  readonly Skeleton: new (bones: Bone[], boneInverses?: Matrix4[]) => Skeleton;
  readonly DataTexture: new (
    data: Uint8Array,
    width: number,
    height: number,
  ) => FigureDataTexture;
  readonly MeshBasicNodeMaterial: new () => MeshBasicNodeMaterial;
  readonly NearestFilter: number;
  readonly ClampToEdgeWrapping: number;
  readonly DoubleSide: number;
};

/** The same module, typed with the members above. */
export function figureThree(three: ThreeModule): FigureThreeModule {
  return skinningThree(three) as FigureThreeModule;
}
