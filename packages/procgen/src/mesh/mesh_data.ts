/**
 * Generated mesh data (PROC-05, M11 contract §3.1, ADR 0078): typed arrays that carry Palette
 * Slots, not colors, so Generators stay worker-safe and render recolors on a style change.
 *
 * @module
 */

import type { ValidationProblem, Vec3 } from "@toyart/core";
import { bakeSpecProblems, type TextureBakeSpec } from "../bakes/texture_bake_spec.ts";
import { procgenErrors } from "../procgen_errors.ts";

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
  /** Lightness factor per vertex (the vertical gradient since M21); 1 = unchanged; 0.5..1.5. */
  readonly shade: Float32Array;
  /** Wind sway weight per vertex: 0 rigid (trunks, rocks, Kit Pieces) … 1 free tip. */
  readonly sway: Float32Array;
  /** Counter-clockwise triangles. */
  readonly indices: Uint32Array;
  /** Palette Slot names (kebab-case), 1..255 entries. */
  readonly slots: readonly string[];
  /** Material Family name (`felt`, `wood`, `clay`, ...); checked by render, not by procgen. */
  readonly family: string;
  /**
   * Per vertex: [ao 0–1 (1 = open), curvature −1–1 (convex > 0), wear 0–1, reserved 0] (M21 §10).
   * Neutral `(1, 0, 0, 0)` until `computeMeshDetail` fills it (`finishMesh` does for every
   * shipped mesh Generator).
   */
  readonly detail: MeshDetail;
  /** Optional Texture Bake for this part; null = the family's default bake from style. */
  readonly bake: TextureBakeSpec | null;
}

/**
 * Per-vertex generated detail (M21 §10): {@link MESH_DETAIL_STRIDE} floats per vertex,
 * `[ao 0–1 (1 = open), curvature −1–1 (convex > 0), wear 0–1, reserved 0]`, uploaded as the
 * `toyDetail` vec4 attribute.
 */
export type MeshDetail = Float32Array;

/** Floats per vertex in `MeshData.detail`. */
export const MESH_DETAIL_STRIDE = 4;

/** Neutral detail for `vertexCount` vertices: ao 1 (open), curvature 0, wear 0, reserved 0. */
export function neutralMeshDetail(vertexCount: number): MeshDetail {
  const detail = new Float32Array(vertexCount * MESH_DETAIL_STRIDE);
  for (let i = 0; i < detail.length; i += MESH_DETAIL_STRIDE) detail[i] = 1;
  return detail;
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

/** Most Palette Slots one part may name (slot indices are bytes). */
export const MAX_MESH_SLOTS = 255;
/** Most parts one GeneratedMesh may have. */
export const MAX_MESH_PARTS = 4;
/** Allowed deviation of a normal's length from 1. */
const NORMAL_TOLERANCE = 1e-3;

/** The number of vertices of one part. */
export function meshVertexCount(mesh: MeshData): number {
  return mesh.positions.length / 3;
}

/** The number of triangles over every part of a mesh. */
export function meshTriangleCount(mesh: GeneratedMesh): number {
  let triangles = 0;
  for (const part of mesh.parts) triangles += part.indices.length / 3;
  return triangles;
}

/**
 * Throws TAE7910 listing every problem: array lengths, NaN/Infinity, index out of range, slot
 * index out of range, non-unit normal (|len − 1| > 1e-3), no slots or more than 255 slots.
 */
export function validateMeshData(mesh: MeshData): void {
  const problems = meshDataProblems(mesh, "");
  if (problems.length > 0) throwMeshProblems(`mesh part (${mesh.family})`, problems);
}

/**
 * Throws TAE7910 listing every problem of every part, plus: 1..4 parts, distinct families,
 * finite sockets with unit normals, finite bounds.
 */
export function validateGeneratedMesh(mesh: GeneratedMesh): void {
  const problems: ValidationProblem[] = [];
  if (mesh.parts.length < 1 || mesh.parts.length > MAX_MESH_PARTS) {
    problems.push({ path: "parts", message: `has ${mesh.parts.length} parts, expected 1..4` });
  }
  const families = new Set<string>();
  mesh.parts.forEach((part, index) => {
    if (families.has(part.family)) {
      problems.push({ path: `parts/${index}`, message: `family "${part.family}" repeats` });
    }
    families.add(part.family);
    problems.push(...meshDataProblems(part, `parts/${index}/`));
  });
  mesh.sockets.forEach((socket, index) => {
    const path = `sockets/${index}`;
    const length = Math.hypot(socket.normal.x, socket.normal.y, socket.normal.z);
    if (!finiteVec(socket.position) || !finiteVec(socket.normal)) {
      problems.push({ path, message: `socket "${socket.name}" is not finite` });
    } else if (Math.abs(length - 1) > NORMAL_TOLERANCE) {
      problems.push({ path, message: `socket "${socket.name}" normal is not unit length` });
    }
  });
  if (!finiteVec(mesh.bounds.min) || !finiteVec(mesh.bounds.max)) {
    problems.push({ path: "bounds", message: "bounds are not finite" });
  }
  if (problems.length > 0) throwMeshProblems("generated mesh", problems);
}

function finiteVec(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

function throwMeshProblems(source: string, problems: readonly ValidationProblem[]): never {
  const shown = problems.slice(0, 8).map((p) => `${p.path}: ${p.message}`).join("; ");
  const more = problems.length > 8 ? `; and ${problems.length - 8} more` : "";
  throw procgenErrors.invalidMeshData({ source, reason: shown + more }, problems);
}

/** Every problem of one part, paths prefixed with `prefix`. */
function meshDataProblems(mesh: MeshData, prefix: string): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  const add = (path: string, message: string) => problems.push({ path: prefix + path, message });
  const vertices = mesh.positions.length / 3;
  if (!Number.isInteger(vertices)) add("positions", "length is not a multiple of 3");
  const expect = (name: string, array: ArrayLike<number>, perVertex: number) => {
    if (array.length !== vertices * perVertex) {
      add(name, `length ${array.length}, expected ${vertices * perVertex}`);
    }
  };
  expect("normals", mesh.normals, 3);
  expect("uvs", mesh.uvs, 2);
  expect("slotIndices", mesh.slotIndices, 1);
  expect("shade", mesh.shade, 1);
  expect("sway", mesh.sway, 1);
  expect("detail", mesh.detail, MESH_DETAIL_STRIDE);
  if (mesh.indices.length % 3 !== 0) add("indices", "length is not a multiple of 3");
  if (mesh.slots.length < 1 || mesh.slots.length > MAX_MESH_SLOTS) {
    add("slots", `has ${mesh.slots.length} entries, expected 1..255`);
  }
  if (mesh.family.length === 0) add("family", "is empty");
  const finite = (name: string, array: Float32Array) => {
    const at = array.findIndex((value) => !Number.isFinite(value));
    if (at >= 0) add(name, `value ${at} is not finite`);
  };
  finite("positions", mesh.positions);
  finite("normals", mesh.normals);
  finite("uvs", mesh.uvs);
  finite("shade", mesh.shade);
  finite("sway", mesh.sway);
  finite("detail", mesh.detail);
  if (mesh.bake !== null) {
    for (const problem of bakeSpecProblems(mesh.bake)) add("bake", problem);
  }
  const badIndex = mesh.indices.findIndex((index) => index >= vertices);
  if (badIndex >= 0) {
    add("indices", `index ${badIndex} is out of range (${mesh.indices[badIndex]})`);
  }
  const badSlot = mesh.slotIndices.findIndex((slot) => slot >= mesh.slots.length);
  if (badSlot >= 0) {
    add("slotIndices", `vertex ${badSlot} names slot ${mesh.slotIndices[badSlot]}`);
  }
  const normals = mesh.normals;
  for (let i = 0; i + 2 < normals.length; i += 3) {
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (Math.abs(length - 1) > NORMAL_TOLERANCE) {
      add("normals", `normal of vertex ${i / 3} has length ${length.toFixed(4)}`);
      break;
    }
  }
  return problems;
}
