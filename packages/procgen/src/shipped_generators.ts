/**
 * The Generators every registry and every Generation Pool worker starts with. Kept apart from the
 * Plugin so worker entries import it without the Plugin's Resources.
 *
 * @module
 */

import type { Generator } from "./generator.ts";
import { terrainDressing } from "./critical/terrain_dressing_generator.ts";
import { cutoutOutline } from "./generators/cutout_outline.ts";
import { MESH_GENERATORS } from "./generators/mesh_generators.ts";
import { scatterPoints } from "./generators/scatter_points.ts";
import { toyFigure } from "./figures/toy_figure_generator.ts";

/**
 * The Generators every registry starts with: M03's two, the M11 mesh and points Generators and the
 * M12 dressing of critical terrain (`terrainDressing@1`, which needs `input.critical`) and the
 * M21 Toy Figure Generator (`toyFigure@1`).
 */
export const SHIPPED_GENERATORS: readonly Generator[] = [
  cutoutOutline as unknown as Generator,
  scatterPoints as unknown as Generator,
  ...MESH_GENERATORS,
  terrainDressing as unknown as Generator,
  // M21 §15.1: Toy Figures (output "figure").
  toyFigure as unknown as Generator,
];
