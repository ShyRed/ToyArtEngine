/**
 * The shared last step of every mesh Generator (M21 contract §10, PROC-34): group the parts by
 * Material Family, compute the bounds, then compute the Mesh Detail of all parts at once (each
 * part occludes the others).
 *
 * @module
 */

import { computeMeshDetail, type MeshDetailOptions } from "./mesh_detail.ts";
import type { GeneratedMesh, MeshData, MeshSocket } from "./mesh_data.ts";
import { generatedMesh } from "./mesh_ops.ts";

/**
 * `generatedMesh(parts, sockets)` with `MeshData.detail` filled by {@link computeMeshDetail}
 * (`detail` options default to the TUNED values; pass the Generator's seed so edge wear varies).
 * Each part gets a fresh `detail` array, so a part the caller still holds is never written.
 */
export function finishMesh(
  parts: readonly MeshData[],
  sockets: readonly MeshSocket[] = [],
  detail: MeshDetailOptions = {},
): GeneratedMesh {
  const grouped = generatedMesh(parts, sockets);
  const mesh: GeneratedMesh = {
    ...grouped,
    parts: grouped.parts.map((part) => ({ ...part, detail: new Float32Array(part.detail.length) })),
  };
  computeMeshDetail(mesh, detail);
  return mesh;
}
