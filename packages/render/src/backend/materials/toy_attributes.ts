/**
 * Vertex attribute names the toy material graphs read that loaders write (M03 §6), apart from the
 * graphs (`toy_material.ts`), so the mesh and model loaders, which are in a Game's eager chunks,
 * name them without pulling in the TSL graph code.
 *
 * @module
 */

/** Bind-pose position in the unit box (M04 §12.4); every mesh-kind geometry carries it. */
export const TOY_BIND_POSITION_ATTRIBUTE = "toyBindPosition";

/**
 * Mesh detail per vertex (M21 §10): ao (1 = open), curvature, wear, reserved. Generated meshes
 * carry `MeshData.detail`; glTF models, primitives and Paper Cutouts carry the neutral
 * {@link NEUTRAL_TOY_DETAIL}. Instanced generated draws leave it out (their vertex buffers are
 * full, `INSTANCED_OMITTED_ATTRIBUTES`).
 */
export const TOY_DETAIL_ATTRIBUTE = "toyDetail";

/** The neutral mesh detail of one vertex: open, flat, unworn. */
export const NEUTRAL_TOY_DETAIL: readonly [number, number, number, number] = [1, 0, 0, 0];

/** Neutral `toyDetail` values (4 per vertex) for `vertexCount` vertices. */
export function neutralToyDetail(vertexCount: number): Float32Array {
  const detail = new Float32Array(vertexCount * 4);
  for (let i = 0; i < detail.length; i += 4) detail[i] = NEUTRAL_TOY_DETAIL[0];
  return detail;
}
