/**
 * The data types of the decal geometry (M16 contract §16): the decal box, a target mesh and the
 * built mesh. Type-only, so the renderer and the surface search share them without loading the
 * geometry code (`decal_geometry.ts` arrives through `import()` like the renderer).
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";

/** Builds a decal mesh against target meshes (`buildDecalGeometry` of `decal_geometry.ts`). */
export type DecalGeometryBuilder = (
  projector: DecalProjector,
  sources: readonly DecalSource[],
) => DecalGeometryData;

/** The decal's box in render space (World Position minus the Floating Origin). */
export interface DecalProjector {
  /** Box centre in render space. */
  readonly center: Readonly<Vec3>;
  /** Box rotation (box space to render space). */
  readonly rotation: Readonly<Quat>;
  /** Box size in metres (x, y = depth along the normal, z). */
  readonly size: Readonly<Vec3>;
}

/** A vertex attribute as three's `BufferAttribute` reads it. */
export interface DecalAttribute {
  readonly count: number;
  getX(index: number): number;
  getY(index: number): number;
  getZ(index: number): number;
}

/** One target mesh: its geometry plus the local-to-render matrix (three's `matrixWorld`). */
export interface DecalSource {
  readonly position: DecalAttribute;
  /** Vertex normals in local space; null: flat face normals. */
  readonly normal: DecalAttribute | null;
  /** Triangle indices; null: every three vertices form a triangle. */
  readonly index: { readonly count: number; getX(index: number): number } | null;
  /** Column-major 4 × 4 local-to-render matrix. */
  readonly matrix: ArrayLike<number>;
}

/** The built decal mesh in box space (non-indexed triangles). */
export interface DecalGeometryData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly vertexCount: number;
}
