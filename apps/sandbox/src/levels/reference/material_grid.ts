/**
 * The material sphere grid of the reference Levels (M03 contract §13.1): 13 spheres of Ø 0.8 m, one
 * per Material Family, each in a color from `SHARED_PALETTE_SLOTS`. Diorama lays them out in a
 * 5 × 3 grid with 1.4 m spacing, Storybook in one row on a shelf plank.
 *
 * @module
 */

import type { MaterialFamilyId, SpawnData, Vec3 } from "@toyart/engine";
import { roundedBlock, sphere } from "./reference_shapes.ts";

/** Sphere diameter, in meters. */
export const MATERIAL_SPHERE_DIAMETER = 0.8;

/** Grid spacing (Diorama) between sphere centers, in meters. */
export const MATERIAL_GRID_SPACING = 1.4;

/** One sphere per Material Family with its color, in `MATERIAL_FAMILIES` order. */
export const MATERIAL_SPHERES: readonly {
  readonly family: MaterialFamilyId;
  readonly color: string;
}[] = [
  { family: "vinyl", color: "hero-primary" },
  { family: "glossyPlastic", color: "sky-blue" },
  { family: "clay", color: "coral" },
  { family: "felt", color: "mint" },
  { family: "wood", color: "wood" },
  { family: "ceramic", color: "cream" },
  { family: "fabric", color: "lavender" },
  { family: "paper", color: "warm-paper" },
  { family: "gelWater", color: "sky-blue" },
  { family: "collectible", color: "collectible" },
  { family: "emissive", color: "sunflower" },
  { family: "paintedMetal", color: "tomato" },
  { family: "glassMarble", color: "bubblegum" },
];

function named(index: number): SpawnData {
  return { name: { value: `sphere-${MATERIAL_SPHERES[index].family}` } };
}

/** The 5 × 3 grid (row-major from the back left), centered at `center` on the ground (y = 0). */
export function materialSphereGrid(center: Readonly<Vec3>): SpawnData[] {
  const columns = 5;
  const rows = 3;
  return MATERIAL_SPHERES.map(({ family, color }, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return sphere(
      {
        x: center.x + (column - (columns - 1) / 2) * MATERIAL_GRID_SPACING,
        y: center.y + MATERIAL_SPHERE_DIAMETER / 2,
        z: center.z + (row - (rows - 1) / 2) * MATERIAL_GRID_SPACING,
      },
      MATERIAL_SPHERE_DIAMETER,
      family,
      color,
      named(index),
    );
  });
}

/** The 13 spheres in one row on a wooden shelf plank whose top is at `plankTop`, centered on x. */
export function materialSphereShelf(centerX: number, plankTop: number, z: number): SpawnData[] {
  const spacing = 1.0;
  const width = spacing * MATERIAL_SPHERES.length;
  const plank = roundedBlock(
    { x: centerX, y: plankTop - 0.1, z },
    { x: width + 0.4, y: 0.2, z: 1 },
    { family: "wood", color: "light-wood", name: "shelfPlank" },
  );
  const spheres = MATERIAL_SPHERES.map(({ family, color }, index) =>
    sphere(
      {
        x: centerX + (index - (MATERIAL_SPHERES.length - 1) / 2) * spacing,
        y: plankTop + MATERIAL_SPHERE_DIAMETER / 2,
        z,
      },
      MATERIAL_SPHERE_DIAMETER,
      family,
      color,
      named(index),
    )
  );
  return [plank, ...spheres];
}
