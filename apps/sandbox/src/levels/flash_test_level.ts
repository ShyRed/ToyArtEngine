/**
 * Level "flashTest" (A11Y-09; M18 contract §13.7, ADR 0123): the fixture of `flash_limiter.e2e.ts`.
 * Automation and dev builds only: `levels_by_name.ts` registers it behind a literal
 * `import.meta.env` gate that Vite folds, so a plain production build leaves the module out.
 *
 * The Level flashes the whole screen by itself, without `renderer.flash`, so the Luminance Guard
 * of the post graph has something to damp: a white board fills the fixed three-quarter view, and a
 * dark cover over it slides in and out of the view ten times per second (a looping tween on its
 * visual offset). Two `sparkle` particle emitters at their highest rate burst over the board. The
 * e2e test adds `renderer.flash()` calls at 10 per second on top (see the M18 Q notes: a code
 * Level has no handle on the renderer), so the Flash Limiter and the guard both have work.
 *
 * @module
 */

import { defineLevel, type LevelDefinition, tween } from "@toyart/engine";
import { threeQuarterReferenceCamera } from "./reference/reference_camera.ts";

/** Size of the white board and the dark cover (m): larger than the view of the fixed camera. */
const BOARD_SIZE = 160;

/** Cover cycles per second (one cycle = in and out of the view). */
export const FLASH_TEST_HZ = 10;

/** Level "flashTest": a white board under a dark cover that slides away 10 times per second. */
export function flashTestLevel(): LevelDefinition {
  return defineLevel({
    name: "flashTest",
    perspective: "topDown",
    doc: "A11Y-09 fixture: a full-screen white flash 10 times per second plus sparkle bursts.",
    entities: [
      threeQuarterReferenceCamera({ x: 0, y: 0, z: 0 }),
      {
        name: { value: "whiteBoard" },
        transform: { position: { y: -0.1 } },
        mesh: {
          shape: "box",
          size: { x: BOARD_SIZE, y: 0.2, z: BOARD_SIZE },
          color: "#ffffff",
          family: "paper",
          castShadow: false,
        },
      },
      {
        name: { value: "darkCover" },
        transform: { position: { y: 0.4 } },
        mesh: {
          shape: "box",
          size: { x: BOARD_SIZE, y: 0.2, z: BOARD_SIZE },
          color: "#101018",
          family: "felt",
          castShadow: false,
        },
      },
      ...[-3, 3].map((x, index) => ({
        name: { value: `sparkles${index}` },
        transform: { position: { x, y: 1, z: 0 } },
        particleEmitter: { preset: "sparkle" as const, rate: 200, seed: index + 1 },
      })),
    ],
    setup(world) {
      const cover = world.findByName("darkCover");
      if (cover === undefined) return;
      // Out of the view and back: half a cycle each way, forever.
      tween(world, cover, "mesh.offset.position.x", {
        by: BOARD_SIZE * 2,
        duration: 0.5 / FLASH_TEST_HZ,
        ease: "linear",
        repeat: -1,
        yoyo: true,
      });
    },
  });
}
