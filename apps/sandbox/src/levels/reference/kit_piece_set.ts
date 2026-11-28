/**
 * The Kit Piece sets of the reference Levels (M03 contract §13.1), as plain spawn data:
 *
 * - Diorama: 1 × 1 × 1 rounded blocks (wood, clay), a 2-step stair (clay), fence posts and rails
 *   (wood), a wall module with seam grooves (ceramic `cream`: three panels with 4 cm grooves
 *   between them) and a felt ramp.
 * - Storybook: 1 × 1 and 2 × 1 blocks, a 22.5° slope and a one-way cap.
 *
 * Every block is beveled per the art-style rule (`bevelFor`).
 *
 * @module
 */

import { quat, type SpawnData } from "@toyart/engine";
import { at, roundedBlock } from "./reference_shapes.ts";

/** The Diorama Kit Piece set in a strip starting at `x0`, centered on depth `z`, on y = 0. */
export function dioramaKitPieces(x0: number, z: number): SpawnData[] {
  const pieces: SpawnData[] = [
    roundedBlock(at(x0, 0.5, z), at(1, 1, 1), {
      family: "wood",
      color: "light-wood",
      name: "kitWood",
    }),
    roundedBlock(at(x0 + 1.2, 0.5, z), at(1, 1, 1), {
      family: "clay",
      color: "coral",
      name: "kitClay",
    }),
    // 2-step stair: a low and a high step, 0.5 m apart.
    roundedBlock(at(x0 + 2.3, 0.25, z), at(0.6, 0.5, 1), { family: "clay", color: "sunflower" }),
    roundedBlock(at(x0 + 2.9, 0.5, z), at(0.6, 1, 1), { family: "clay", color: "sunflower" }),
  ];
  // Fence: three posts and two rails.
  const fenceX = x0 + 3.8;
  for (let i = 0; i < 3; i++) {
    pieces.push(
      roundedBlock(at(fenceX + i * 0.9, 0.4, z), at(0.14, 0.8, 0.14), {
        family: "wood",
        color: "wood",
      }),
    );
  }
  for (const y of [0.35, 0.65]) {
    pieces.push(
      roundedBlock(at(fenceX + 0.9, y, z), at(1.95, 0.1, 0.07), {
        family: "wood",
        color: "light-wood",
      }),
    );
  }
  // Wall module: three ceramic panels; the gaps between them are the seam grooves.
  const wallX = x0 + 6.3;
  for (let i = 0; i < 3; i++) {
    pieces.push(
      roundedBlock(at(wallX + i * 0.64, 0.6, z), at(0.6, 1.2, 0.3), {
        family: "ceramic",
        color: "cream",
        name: i === 1 ? "kitWall" : undefined,
      }),
    );
  }
  // Felt ramp: a slab tilted 20° about z.
  pieces.push(
    roundedBlock(at(x0 - 1.6, 0.25, z), at(1.6, 0.25, 1), {
      family: "felt",
      color: "mint",
      name: "kitRamp",
      rotation: quat.fromEulerDeg(quat.identity(), 0, 0, 20),
    }),
  );
  return pieces;
}

/** The Storybook Kit Piece set: blocks left of `leftX`, slope and one-way cap right of `rightX`. */
export function storybookKitPieces(leftX: number, rightX: number, z: number): SpawnData[] {
  return [
    roundedBlock(at(leftX - 0.5, 0.5, z), at(1, 1, 1), {
      family: "wood",
      color: "light-wood",
      name: "kitBlock1x1",
    }),
    roundedBlock(at(leftX - 2.2, 0.5, z), at(2, 1, 1), {
      family: "wood",
      color: "wood",
      name: "kitBlock2x1",
    }),
    roundedBlock(at(rightX + 1.1, 0.4, z), at(2.2, 0.3, 1.2), {
      family: "felt",
      color: "mint",
      name: "kitSlope",
      rotation: quat.fromEulerDeg(quat.identity(), 0, 0, 22.5),
    }),
    roundedBlock(at(rightX + 2.6, 1.6, z), at(1.4, 0.3, 1.2), {
      family: "vinyl",
      color: "coral",
      name: "kitOneWayCap",
    }),
  ];
}
