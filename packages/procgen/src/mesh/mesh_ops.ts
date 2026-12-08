/**
 * Mesh utilities (PROC-05; M11 contract §3.4): transform, merge, mirror, convex union, recolor,
 * group by Material Family and bounds.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { procgenErrors } from "../procgen_errors.ts";
import { MeshBuilder, type MeshTransform } from "./mesh_builder.ts";
import { type GeneratedMesh, MAX_MESH_PARTS, type MeshData, type MeshSocket } from "./mesh_data.ts";

/** Distance a vertex must lie inside another part's hull to count as hidden (meters). */
const UNION_EPSILON = 1e-4;

/** A transformed copy (scale, rotation, position; normals by the inverse transpose). */
export function transformMesh(mesh: MeshData, transform: MeshTransform): MeshData {
  const builder = new MeshBuilder({ family: mesh.family });
  builder.append(mesh, transform);
  return builder.build();
}

/**
 * Concatenates parts of the same family (TAE7910 otherwise, and for an empty list); slot tables
 * are unioned in order of first use.
 */
export function mergeMeshes(
  meshes: readonly MeshData[],
  transforms?: readonly (MeshTransform | undefined)[],
): MeshData {
  if (meshes.length === 0) {
    throw procgenErrors.invalidMeshData({ source: "mergeMeshes", reason: "no meshes to merge" });
  }
  const family = meshes[0].family;
  const builder = new MeshBuilder({ family });
  meshes.forEach((mesh, index) => {
    if (mesh.family !== family) {
      throw procgenErrors.invalidMeshData({
        source: "mergeMeshes",
        reason: `mesh ${index} is family "${mesh.family}", expected "${family}"`,
      });
    }
    builder.append(mesh, transforms?.[index]);
  });
  return builder.build();
}

/** Mirrors across the plane through the origin normal to `axis` and flips the winding. */
export function mirrorMesh(mesh: MeshData, axis: "x" | "y" | "z"): MeshData {
  const scale = { x: axis === "x" ? -1 : 1, y: axis === "y" ? -1 : 1, z: axis === "z" ? -1 : 1 };
  return transformMesh(mesh, { scale });
}

/** Recolors every vertex to one Palette Slot. */
export function setSlot(mesh: MeshData, slot: string): MeshData {
  return { ...copyMesh(mesh), slotIndices: new Uint8Array(mesh.slotIndices.length), slots: [slot] };
}

/**
 * Groups parts by family (in order of first appearance) and merges each group; more than 4
 * families: TAE7910.
 */
export function groupByFamily(parts: readonly MeshData[]): MeshData[] {
  const groups = new Map<string, MeshData[]>();
  for (const part of parts) {
    const group = groups.get(part.family);
    if (group === undefined) groups.set(part.family, [part]);
    else group.push(part);
  }
  if (groups.size > MAX_MESH_PARTS) {
    throw procgenErrors.invalidMeshData({
      source: "groupByFamily",
      reason: `${groups.size} Material Families (${[...groups.keys()].join(", ")}), at most 4`,
    });
  }
  return [...groups.values()].map((group) => group.length === 1 ? group[0] : mergeMeshes(group));
}

/** Axis-aligned bounds over every vertex of `parts`; zero bounds for no vertices. */
export function boundsOf(parts: readonly MeshData[]): { min: Vec3; max: Vec3 } {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const part of parts) {
    const p = part.positions;
    for (let i = 0; i < p.length; i += 3) {
      min.x = Math.min(min.x, p[i]);
      min.y = Math.min(min.y, p[i + 1]);
      min.z = Math.min(min.z, p[i + 2]);
      max.x = Math.max(max.x, p[i]);
      max.y = Math.max(max.y, p[i + 1]);
      max.z = Math.max(max.z, p[i + 2]);
    }
  }
  if (min.x === Infinity) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  return { min, max };
}

/**
 * Simple boolean union of CONVEX parts: merges them and drops every triangle whose three
 * vertices lie strictly inside another part's convex hull (epsilon 1e-4 m). A part that is not
 * convex removes nothing (it is merged as is). This is the only boolean operation.
 */
export function unionConvex(meshes: readonly MeshData[]): MeshData {
  const hulls = meshes.map((mesh) => convexPlanes(mesh));
  const kept = meshes.map((mesh, index) =>
    dropTriangles(
      mesh,
      (x, y, z) =>
        hulls.some((planes, other) =>
          other !== index && planes !== null && inside(planes, x, y, z)
        ),
    )
  );
  return mergeMeshes(kept);
}

/** The face planes (nx, ny, nz, d) of a closed convex mesh, or null when it is not convex. */
function convexPlanes(mesh: MeshData): Float64Array | null {
  const p = mesh.positions;
  const indices = mesh.indices;
  const planes: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-12) continue;
    const d = (nx * p[a] + ny * p[a + 1] + nz * p[a + 2]) / length;
    planes.push(nx / length, ny / length, nz / length, d);
  }
  if (planes.length === 0) return null;
  for (let v = 0; v < p.length; v += 3) {
    for (let i = 0; i < planes.length; i += 4) {
      const distance = planes[i] * p[v] + planes[i + 1] * p[v + 1] + planes[i + 2] * p[v + 2] -
        planes[i + 3];
      if (distance > UNION_EPSILON) return null;
    }
  }
  return new Float64Array(planes);
}

function inside(planes: Float64Array, x: number, y: number, z: number): boolean {
  for (let i = 0; i < planes.length; i += 4) {
    if (planes[i] * x + planes[i + 1] * y + planes[i + 2] * z - planes[i + 3] > -UNION_EPSILON) {
      return false;
    }
  }
  return true;
}

/** A copy without the triangles whose three vertices satisfy `hidden` (vertices are kept). */
function dropTriangles(
  mesh: MeshData,
  hidden: (x: number, y: number, z: number) => boolean,
): MeshData {
  const p = mesh.positions;
  const vertexHidden = new Uint8Array(p.length / 3);
  for (let v = 0; v < vertexHidden.length; v++) {
    vertexHidden[v] = hidden(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]) ? 1 : 0;
  }
  const indices: number[] = [];
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = mesh.indices[t], b = mesh.indices[t + 1], c = mesh.indices[t + 2];
    if (vertexHidden[a] && vertexHidden[b] && vertexHidden[c]) continue;
    indices.push(a, b, c);
  }
  return { ...copyMesh(mesh), indices: new Uint32Array(indices) };
}

/** A copy that owns its arrays. */
function copyMesh(mesh: MeshData): MeshData {
  return {
    positions: mesh.positions.slice(),
    normals: mesh.normals.slice(),
    uvs: mesh.uvs.slice(),
    slotIndices: mesh.slotIndices.slice(),
    shade: mesh.shade.slice(),
    sway: mesh.sway.slice(),
    indices: mesh.indices.slice(),
    slots: [...mesh.slots],
    family: mesh.family,
    detail: mesh.detail.slice(),
    bake: mesh.bake === null ? null : structuredClone(mesh.bake),
  };
}

/** A GeneratedMesh of `parts` (grouped by family) and `sockets`, with its bounds computed. */
export function generatedMesh(
  parts: readonly MeshData[],
  sockets: readonly MeshSocket[] = [],
): GeneratedMesh {
  const grouped = groupByFamily(parts);
  return { parts: grouped, sockets, bounds: boundsOf(grouped) };
}
