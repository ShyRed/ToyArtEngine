/**
 * Static Batch merging (M11 contract §11.5). Stub: stream B owns this file.
 *
 * @module
 */

import type { GeneratedMesh, MeshData } from "./mesh_data.ts";

/** Merges single-instance meshes (each with a column-major 4×4 matrix) into one part per family. */
export function mergeStaticItems(
  _items: readonly { readonly mesh: GeneratedMesh; readonly matrix: Float32Array }[],
): MeshData[] {
  throw new Error("not implemented");
}
