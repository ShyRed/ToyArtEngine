/**
 * The back of Shelf 1 (M03 contract §13.5, REN-14, REN-21): the shelf's back wall with a paper
 * window in it, Paper Cutout stars and clouds pinned to the wall, and paper hills and sky seen
 * through the window.
 *
 * Every cutout is a `paperCutout` (a flat card with edge thickness and an outline) with a
 * `parallaxLayer`, which tints it toward the horizon by its depth layer (`style.parallax`):
 *
 * | Layer | Depth (z)  | Cutouts                                        |
 * | ----- | ---------- | ---------------------------------------------- |
 * | wall  | -3.3 m     | back wall (lacquered board), window frame      |
 * | L2    | -3.05 m    | stars (`sunflower`) and clouds (`cream`)       |
 * | L3    | -18..-30 m | hills (`felt-grass`), sky card (`sky-blue`)    |
 *
 * The hills sit far behind the window, so they slide against its frame as the side-scroller camera
 * follows the Player: real parallax, no per-Frame code. The colors are Shared Palette Slots, so the
 * backdrop renders under either Style Preset. Cutouts are visual Components: gameplay and the State
 * Hash ignore them.
 *
 * @module
 */

import type { SpawnData, Vec3 } from "@toyart/engine";
import { decor } from "./graybox.ts";

/** Depth of the back wall's center (its front face is 0.1 m nearer). */
export const BACK_WALL_Z = -3.3;

/** The window opening in the back wall (meters, World Space). */
export const SHELF_WINDOW = { left: 6, right: 18, bottom: 2.5, top: 6.5 } as const;

/** Extent of the back wall: the shelf from bookend to bookend, floor to the top of the frame. */
const WALL = { left: -3.5, right: 60.5, bottom: -3, top: 9 } as const;

/** One wall panel between two x and two y values (the wall is four panels around the window). */
function wallPanel(left: number, right: number, bottom: number, top: number): SpawnData {
  return decor({
    at: { x: (left + right) / 2, y: (bottom + top) / 2, z: BACK_WALL_Z },
    size: { x: right - left, y: top - bottom, z: 0.2 },
    color: "warm-paper",
    family: "wood",
  });
}

/** The back wall with the window opening, and the window's wooden frame and cross bars. */
export function backWall(): SpawnData[] {
  const w = SHELF_WINDOW;
  const frameZ = BACK_WALL_Z + 0.2;
  const bar = 0.3;
  const frame = (at: Vec3, size: Vec3) =>
    decor({
      at: { ...at, z: frameZ },
      size: { ...size, z: 0.2 },
      color: "light-wood",
      family: "wood",
    });
  const midX = (w.left + w.right) / 2;
  const midY = (w.bottom + w.top) / 2;
  const width = w.right - w.left;
  const height = w.top - w.bottom;
  return [
    wallPanel(WALL.left, w.left, WALL.bottom, WALL.top),
    wallPanel(w.right, WALL.right, WALL.bottom, WALL.top),
    wallPanel(w.left, w.right, WALL.bottom, w.bottom),
    wallPanel(w.left, w.right, w.top, WALL.top),
    frame({ x: midX, y: w.top + bar / 2, z: 0 }, { x: width + 2 * bar, y: bar, z: 0 }),
    frame({ x: midX, y: w.bottom - bar / 2, z: 0 }, { x: width + 2 * bar, y: bar, z: 0 }),
    frame({ x: w.left - bar / 2, y: midY, z: 0 }, { x: bar, y: height, z: 0 }),
    frame({ x: w.right + bar / 2, y: midY, z: 0 }, { x: bar, y: height, z: 0 }),
    frame({ x: midX, y: midY, z: 0 }, { x: 0.15, y: height, z: 0 }),
    frame({ x: midX, y: midY, z: 0 }, { x: width, y: 0.15, z: 0 }),
  ];
}

/** A star or cloud card pinned to the wall: layer L2, with a gentle idle wobble. */
function wallCutout(shape: "star" | "cloud", x: number, y: number, seed: number): SpawnData {
  const star = shape === "star";
  return {
    transform: { position: { x, y, z: BACK_WALL_Z + 0.25 } },
    paperCutout: {
      shape,
      size: star ? { x: 1, y: 1 } : { x: 2.4, y: 1.2 },
      seed,
      color: star ? "sunflower" : "cream",
      castShadow: false,
    },
    parallaxLayer: { layer: 2 },
    cutoutMotion: {}, // idle wobble
  };
}

/** Stars and clouds on the wall, above the books and clear of the window (bottom-center points). */
export function wallDecorations(): SpawnData[] {
  return [
    wallCutout("cloud", 1.5, 5.6, 1),
    wallCutout("star", 4, 4.2, 2),
    wallCutout("star", 21.5, 6, 3),
    wallCutout("cloud", 26.5, 6.6, 4),
    wallCutout("cloud", 37.5, 4.6, 5),
    wallCutout("star", 41.5, 6.2, 6),
    wallCutout("star", 48.5, 7.2, 7),
    wallCutout("cloud", 56, 7.6, 8),
  ];
}

/** A far card seen through the window: layer L3, no shadows (it is outside the shadow map). */
function farCutout(
  shape: "hill" | "rect",
  at: Vec3,
  size: { readonly x: number; readonly y: number },
  color: string,
  seed: number,
): SpawnData {
  return {
    transform: { position: { ...at } },
    paperCutout: { shape, size: { ...size }, seed, color, castShadow: false, receiveShadow: false },
    parallaxLayer: { layer: 3 },
  };
}

/**
 * The view through the window: two rows of `felt-grass` hills in front of a `sky-blue` sky card.
 * They span x -10..36, wide enough that the window never shows their ends while the camera follows
 * the Player past it.
 */
export function windowView(): SpawnData[] {
  const nearHills = [-4, 7, 18, 29].map((x, i) =>
    farCutout("hill", { x, y: -1.5, z: -18 }, { x: 13, y: 5.5 }, "felt-grass", 11 + i)
  );
  const farHills = [1, 15, 29].map((x, i) =>
    farCutout("hill", { x, y: -1.5, z: -24 }, { x: 17, y: 7.5 }, "felt-grass", 21 + i)
  );
  const sky = farCutout("rect", { x: 12, y: -6, z: -30 }, { x: 72, y: 20 }, "sky-blue", 31);
  return [...nearHills, ...farHills, sky];
}

/** Everything behind the shelf's books: wall, window, wall cutouts and the view outside. */
export function shelfBackdrop(): SpawnData[] {
  return [...backWall(), ...wallDecorations(), ...windowView()];
}
