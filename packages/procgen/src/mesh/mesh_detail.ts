/**
 * Generated mesh detail (M21 contract §10, PROC-34): per-vertex hemisphere AO, curvature and edge
 * wear in `MeshData.detail`, computed in the Generation Pool across every part of a mesh.
 *
 * - Implementation note (Seed): this is the seam. `computeMeshDetail` writes the neutral detail
 *   `(1, 0, 0, 0)` until the voxel ray march, curvature and wear land (stream S); its signature
 *   and options are final.
 *
 * @module
 */

import type { GeneratedMesh } from "./mesh_data.ts";
import { MESH_DETAIL_STRIDE } from "./mesh_data.ts";

/** Options of {@link computeMeshDetail}; every field has a TUNED default. */
export interface MeshDetailOptions {
  /** Rays per vertex (TUNED 24). */
  rays?: number;
  /** Voxel grid cells on the longest axis (TUNED 32). */
  grid?: number;
  /** Max ray length as a fraction of the bounds diagonal (TUNED 0.35). */
  reach?: number;
  /** Edge wear: the curvature threshold above which wear starts. */
  wearThreshold?: number;
  /** Edge wear: the noise seed. */
  seed?: number;
}

/**
 * Pure over its input (writes only `detail` of every part, in place): hemisphere AO by voxel ray
 * march, curvature from neighbour normals, wear from convexity × noise. The other parts of `mesh`
 * occlude each part.
 */
export function computeMeshDetail(mesh: GeneratedMesh, _options: MeshDetailOptions = {}): void {
  for (const part of mesh.parts) {
    const detail = part.detail;
    for (let i = 0; i + MESH_DETAIL_STRIDE <= detail.length; i += MESH_DETAIL_STRIDE) {
      detail[i] = 1;
      detail[i + 1] = 0;
      detail[i + 2] = 0;
      detail[i + 3] = 0;
    }
  }
}
