/**
 * The Cosmetic Generators M11 ships for meshes and decor points (PROC-05–PROC-09, PROC-11;
 * M11 contract §8) and the M21 nature Generators (PROC-36; M21 contract §14.1). The plugin
 * registers them next to `cutoutOutline@1` and `scatterPoints@1`.
 *
 * @module
 */

import type { Generator } from "../generator.ts";
import { building } from "../grammar/building_generator.ts";
import { kitPiece } from "../kit/kit_piece_generator.ts";
import { cactus } from "../nature/cactus_generator.ts";
import { mushroom } from "../nature/mushroom_generator.ts";
import { rockStack } from "../nature/rock_stack_generator.ts";
import { plant } from "../plants/plant_generator.ts";
import { toyPrimitive } from "../primitives/toy_primitive_generator.ts";
import { rock } from "../rocks/rock_generator.ts";
import { decorScatter } from "../scatter/decor_scatter_generator.ts";

/**
 * toyPrimitive@2, kitPiece@2, building@2, plant@2, rock@2 (version 2: Mesh Detail, M21 §10),
 * decorScatter@1, mushroom@1, cactus@1 and rockStack@1.
 */
export const MESH_GENERATORS: readonly Generator[] = [
  toyPrimitive,
  kitPiece,
  building,
  plant,
  rock,
  decorScatter,
  mushroom,
  cactus,
  rockStack,
] as unknown as readonly Generator[];
