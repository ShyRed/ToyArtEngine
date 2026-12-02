/**
 * Generated mesh data (PROC-05, M11 contract §3.1, ADR 0078): typed arrays that carry Palette
 * Slots, not colors, so Generators stay worker-safe and render recolors on a style change.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";

/**
 * One part of a generated mesh: one Material Family, indexed triangles, +Y up, meters, pivot
 * bottom-center (asset-authoring.md). Every array is tightly packed and owned.
 */
export interface MeshData {
  /** xyz per vertex. */
  readonly positions: Float32Array;
  /** Unit xyz per vertex. */
  readonly normals: Float32Array;
  /** uv per vertex (1 uv = 1 m, so detail recipes keep a constant scale). */
  readonly uvs: Float32Array;
  /** Index into `slots` per vertex. */
  readonly slotIndices: Uint8Array;
  /** Lightness factor per vertex (vertical gradient × vertex AO); 1 = unchanged; 0.5..1.5. */
  readonly shade: Float32Array;
  /** Wind sway weight per vertex: 0 rigid (trunks, rocks, Kit Pieces) … 1 free tip. */
  readonly sway: Float32Array;
  /** Counter-clockwise triangles. */
  readonly indices: Uint32Array;
  /** Palette Slot names (kebab-case), 1..255 entries. */
  readonly slots: readonly string[];
  /** Material Family name (`felt`, `wood`, `clay`, ...); checked by render, not by procgen. */
  readonly family: string;
}

/** A named attachment point in mesh space (Kit Pieces, §9.3 of the M11 contract). */
export interface MeshSocket {
  /** "north", "east", "south", "west", "top", "bottom", or a Generator-specific name. */
  readonly name: string;
  readonly position: Vec3;
  /** Unit vector pointing out of the piece. */
  readonly normal: Vec3;
}

/** Axis-aligned bounds in mesh space, meters. */
export interface MeshBounds {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** A mesh Generator's output: 1..4 parts with distinct Material Families, plus sockets. */
export interface GeneratedMesh {
  readonly parts: readonly MeshData[];
  readonly sockets: readonly MeshSocket[];
  /** Bounds over every part. */
  readonly bounds: MeshBounds;
}
