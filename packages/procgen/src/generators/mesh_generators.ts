/**
 * The Cosmetic Generators M11 ships for meshes and decor points (PROC-05–PROC-09, PROC-11;
 * M11 contract §8). The plugin registers them next to `cutoutOutline@1` and `scatterPoints@1`.
 *
 * @module
 */

import type { Generator } from "../generator.ts";
import { building } from "../grammar/building_generator.ts";
import { kitPiece } from "../kit/kit_piece_generator.ts";
import { plant } from "../plants/plant_generator.ts";
import { toyPrimitive } from "../primitives/toy_primitive_generator.ts";
import { rock } from "../rocks/rock_generator.ts";
import { decorScatter } from "../scatter/decor_scatter_generator.ts";

/** toyPrimitive@1, kitPiece@1, building@1, plant@1, rock@1 and decorScatter@1. */
export const MESH_GENERATORS: readonly Generator[] = [
  toyPrimitive,
  kitPiece,
  building,
  plant,
  rock,
  decorScatter,
] as unknown as readonly Generator[];
