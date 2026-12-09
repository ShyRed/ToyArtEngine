/**
 * The Toy Rig as animation sees it (M21 contract §15.3): its bone names and the Asset ID of the
 * built-in mesh meta `mesh.toy-figure`. Animation imports only core, style and assets, so the bone
 * list repeats procgen's `TOY_RIG_BONES`; `packages/engine/src/figures/figure_lists_test.ts` keeps
 * them equal.
 *
 * @module
 */

/** Bone names of the Toy Rig, parent before child (procgen's `TOY_RIG_BONES`). */
export const TOY_FIGURE_RIG_BONES: readonly string[] = Object.freeze([
  "root",
  "hips",
  "spine",
  "chest",
  "neck",
  "head",
  "upperArm-l",
  "hand-l",
  "upperArm-r",
  "hand-r",
  "upperLeg-l",
  "foot-l",
  "upperLeg-r",
  "foot-r",
]);

/** Asset ID of the built-in mesh meta every Toy Figure graph names as its `model`. */
export const TOY_FIGURE_MESH_ID = "mesh.toy-figure";
