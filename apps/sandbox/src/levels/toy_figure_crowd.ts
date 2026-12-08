/**
 * Level "toyFigureCrowd" (PROC-35, ANI-16; M21 contract §15): 5 × 5 Toy Figures from seeds 1–25
 * on a felt board, humanoids and critters in a checkerboard, each with a random spec from its
 * seed, the built-in graph `anim.toy-figure` and its own blink rhythm. The figures idle facing the
 * fixed three-quarter view, so the crowd shows the spread of bodies, parts and faces one seed
 * range gives (`?level=toyFigureCrowd`).
 *
 * @module
 */

import { defineLevel, type LevelDefinition } from "@toyart/engine";
import { threeQuarterReferenceCamera } from "./reference/reference_camera.ts";

/** Figures per row and column. */
export const CROWD_SIDE = 5;
/** Distance between neighbouring figures (m). */
const SPACING = 1.6;

/** The crowd's figures: name, seed, archetype and spot (row-major from the back left). */
export function crowdFigures(): {
  readonly name: string;
  readonly seed: number;
  readonly archetype: "humanoid" | "critter";
  readonly x: number;
  readonly z: number;
}[] {
  const half = ((CROWD_SIDE - 1) * SPACING) / 2;
  return Array.from({ length: CROWD_SIDE * CROWD_SIDE }, (_, index) => {
    const row = Math.floor(index / CROWD_SIDE);
    const column = index % CROWD_SIDE;
    return {
      name: `figure${index + 1}`,
      seed: index + 1,
      archetype: (row + column) % 2 === 0 ? "humanoid" as const : "critter" as const,
      x: column * SPACING - half,
      z: row * SPACING - half,
    };
  });
}

/** Level "toyFigureCrowd". */
export function toyFigureCrowd(): LevelDefinition {
  const size = CROWD_SIDE * SPACING + 2;
  return defineLevel({
    name: "toyFigureCrowd",
    perspective: "topDown",
    doc: "PROC-35 / ANI-16: 25 Toy Figures from seeds 1–25, humanoids and critters, idling.",
    entities: [
      threeQuarterReferenceCamera({ x: 0, y: 0.5, z: 0 }),
      {
        name: { value: "board" },
        transform: { position: { y: -0.1 } },
        mesh: {
          shape: "box",
          size: { x: size, y: 0.2, z: size },
          color: "felt-grass",
          family: "felt",
        },
      },
      ...crowdFigures().map((figure) => ({
        name: { value: figure.name },
        transform: { position: { x: figure.x, y: 0, z: figure.z } },
        toyFigure: { archetype: figure.archetype, seed: figure.seed },
      })),
    ],
  });
}
