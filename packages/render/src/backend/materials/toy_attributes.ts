/**
 * Vertex attribute names the toy material graphs read that loaders write (M03 §6), apart from the
 * graphs (`toy_material.ts`), so the mesh and model loaders, which are in a Game's eager chunks,
 * name them without pulling in the TSL graph code.
 *
 * @module
 */

/** Bind-pose position in the unit box (M04 §12.4); every mesh-kind geometry carries it. */
export const TOY_BIND_POSITION_ATTRIBUTE = "toyBindPosition";
