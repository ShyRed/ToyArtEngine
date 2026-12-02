/**
 * Static Batch merging (PERF-06; M11 contract §11.5): single-instance generated meshes of one
 * Chunk merged into one part per Material Family. Runs in a worker (`{ kind: "merge" }` jobs).
 *
 * @module
 */

import { affineOfMatrix, transformNormal, transformPoint } from "./affine.ts";
import type { GeneratedMesh, MeshData } from "./mesh_data.ts";
import { MeshBuilder } from "./mesh_builder.ts";

/** One mesh placed by a column-major 4×4 matrix (three.js `Matrix4.elements` order). */
export interface StaticMergeItem {
  readonly mesh: GeneratedMesh;
  readonly matrix: Float32Array;
}

/**
 * Applies each item's matrix (positions by the matrix, normals by the inverse transpose of its
 * 3×3 part, renormalized; a mirroring matrix flips the winding), groups every part by family
 * and returns one merged part per family, sorted by family name. No items: no parts.
 */
export function mergeStaticItems(items: readonly StaticMergeItem[]): MeshData[] {
  const builders = new Map<string, MeshBuilder>();
  for (const item of items) {
    const affine = affineOfMatrix(item.matrix);
    for (const part of item.mesh.parts) {
      let builder = builders.get(part.family);
      if (builder === undefined) {
        builder = new MeshBuilder({ family: part.family });
        builders.set(part.family, builder);
      }
      const placed = placePart(part, affine);
      builder.append(placed);
    }
  }
  return [...builders.keys()].sort().map((family) => builders.get(family)!.build());
}

/** A copy of `part` with positions and normals transformed (winding flipped when mirrored). */
function placePart(part: MeshData, affine: ReturnType<typeof affineOfMatrix>): MeshData {
  const positions = new Float32Array(part.positions.length);
  const normals = new Float32Array(part.normals.length);
  for (let i = 0; i < positions.length; i += 3) {
    const p = transformPoint(
      affine,
      part.positions[i],
      part.positions[i + 1],
      part.positions[i + 2],
    );
    const n = transformNormal(affine, part.normals[i], part.normals[i + 1], part.normals[i + 2]);
    positions[i] = p.x;
    positions[i + 1] = p.y;
    positions[i + 2] = p.z;
    normals[i] = n.x;
    normals[i + 1] = n.y;
    normals[i + 2] = n.z;
  }
  let indices = part.indices;
  if (affine.flips) {
    indices = part.indices.slice();
    for (let t = 0; t < indices.length; t += 3) {
      const swap = indices[t + 1];
      indices[t + 1] = indices[t + 2];
      indices[t + 2] = swap;
    }
  }
  return { ...part, positions, normals, indices };
}
