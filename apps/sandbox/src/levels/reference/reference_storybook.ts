/**
 * Level "referenceStorybook" (STY-13, M03 contract §13.1): the Storybook art-style reference under
 * a fixed side-scroller camera at x = 0. Besides `SHARED_PALETTE_SLOTS` it uses Storybook's own
 * slots (`grass-cap`, `hill-near`, `hill-far`, `cloud`, `block-accent`).
 *
 * Layout (lane z = 0, camera at +z):
 *
 * | Group                | Where                                                          |
 * | -------------------- | -------------------------------------------------------------- |
 * | ground               | clay `soil` blocks with felt `grass-cap` tops (top y = 0), x -11 .. 11 |
 * | floating platform    | 3 × 1 at (6.5, 5.5), bonus block (`block-accent`) at (-7.5, 5.5) |
 * | material spheres     | one row on a shelf plank (top y = 3.2) at z = 0                |
 * | character lineup     | on the ground at z = 0.3                                       |
 * | Kit Piece set        | 1 × 1 and 2 × 1 blocks left, 22.5° slope and one-way cap right  |
 * | Paper Cutout row     | z = -1                                                         |
 * | parallax backdrop    | L0 bush, L2 near hills, L3 hills, L4 far hills, L5 clouds      |
 * | particles            | as in referenceDiorama                                         |
 *
 * @module
 */

import { defineLevel, type LevelDefinition, type SpawnData } from "@toyart/engine";
import { parallaxBackdrop } from "../parallax_backdrop.ts";
import { spawnCharacterLineup } from "./character_lineup.ts";
import { cutoutRow } from "./cutout_row.ts";
import { storybookKitPieces } from "./kit_piece_set.ts";
import { materialSphereShelf } from "./material_grid.ts";
import { referenceParticles } from "./reference_diorama.ts";
import { sideScrollerReferenceCamera } from "./reference_camera.ts";
import { at, roundedBlock } from "./reference_shapes.ts";

/** Depth of the character lineup. */
export const STORYBOOK_LINEUP_Z = 0.3;

/** Ground blocks (soil with grass caps), the floating platform and the bonus block. */
function ground(): SpawnData[] {
  const blocks: SpawnData[] = [];
  for (let x = -10; x <= 10; x += 4) {
    blocks.push(
      roundedBlock(at(x, -0.95, 0), at(4, 1.5, 3), { family: "clay", color: "soil" }),
      roundedBlock(at(x, -0.1, 0), at(4, 0.2, 3), { family: "felt", color: "grass-cap" }),
    );
  }
  return [
    ...blocks,
    roundedBlock(at(6.5, 5.5, 0), at(3, 0.5, 1.5), {
      family: "felt",
      color: "grass-cap",
      name: "floatingPlatform",
    }),
    roundedBlock(at(-7.5, 5.5, 0), at(1, 1, 1), {
      family: "glossyPlastic",
      color: "block-accent",
      name: "bonusBlock",
    }),
  ];
}

/** Level "referenceStorybook" (sideScroller, style storybook): the Storybook art-style reference. */
export function referenceStorybook(): LevelDefinition {
  return defineLevel({
    name: "referenceStorybook",
    doc:
      "Storybook art-style reference: grass-capped blocks, sphere shelf, character lineup, Kit Pieces, Paper Cutouts, parallax backdrop.",
    perspective: "sideScroller",
    style: "storybook",
    entities: [
      ...ground(),
      ...materialSphereShelf(0, 3.2, 0),
      ...storybookKitPieces(-6, 6, 0),
      ...cutoutRow(0, 0, -1, "fixed"),
      ...parallaxBackdrop({ fromX: -9, toX: 9 }),
      ...referenceParticles(0, STORYBOOK_LINEUP_Z, { position: at(0, 1.5, 0) }),
      sideScrollerReferenceCamera(at(0, 1, 0)),
    ],
    setup(world) {
      spawnCharacterLineup(world, 0, STORYBOOK_LINEUP_Z);
    },
  });
}
