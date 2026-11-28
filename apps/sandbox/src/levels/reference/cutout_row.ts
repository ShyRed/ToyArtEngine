/**
 * The Paper Cutout row of the reference Levels (M03 contract §13.1): one cutout of each shape, each
 * with `cutoutMotion: {}` (wobble ±1° over 4 s, phase from the Entity id), seeds 1..6, left to right
 * with 0.45 m gaps:
 *
 * | Shape     | Size                      | Color        |
 * | --------- | ------------------------- | ------------ |
 * | `hill`    | 6 × 2.4 m (edge auto)     | `felt-grass` |
 * | `cloud`   | 2 × 1.1 m, 0.9 m up       | `cream`      |
 * | `bush`    | 1.2 × 0.8 m               | `mint`       |
 * | `star`    | 0.8 × 0.8 m, 0.3 m up     | `sunflower`  |
 * | `rect`    | sign 0.8 × 0.5 m, 0.5 m up | `warm-paper` |
 * | `polygon` | fir tree 2.5 m tall, 9 points | `felt-grass` |
 *
 * @module
 */

import type { SpawnData, Vec2 } from "@toyart/engine";

/** The fir tree outline: 9 points, pivot bottom-center (lowest y = 0), 1.6 m wide, 2.5 m tall. */
export const FIR_TREE_POINTS: readonly Vec2[] = [
  { x: -0.15, y: 0 },
  { x: 0.15, y: 0 },
  { x: 0.15, y: 0.4 },
  { x: 0.8, y: 0.4 },
  { x: 0.3, y: 1.3 },
  { x: 0, y: 2.5 },
  { x: -0.3, y: 1.3 },
  { x: -0.8, y: 0.4 },
  { x: -0.15, y: 0.4 },
];

/** One row entry: shape, size (polygon: its bounds), lift above the ground, color. */
interface RowEntry {
  readonly shape: "hill" | "cloud" | "bush" | "star" | "rect" | "polygon";
  readonly width: number;
  readonly height: number;
  readonly lift: number;
  readonly color: string;
}

/** The six cutouts, left to right. */
export const CUTOUT_ROW: readonly RowEntry[] = [
  { shape: "hill", width: 6, height: 2.4, lift: 0, color: "felt-grass" },
  { shape: "cloud", width: 2, height: 1.1, lift: 0.9, color: "cream" },
  { shape: "bush", width: 1.2, height: 0.8, lift: 0, color: "mint" },
  { shape: "star", width: 0.8, height: 0.8, lift: 0.3, color: "sunflower" },
  { shape: "rect", width: 0.8, height: 0.5, lift: 0.5, color: "warm-paper" },
  { shape: "polygon", width: 1.6, height: 2.5, lift: 0, color: "felt-grass" },
];

/** Gap between neighboring cutouts, in meters. */
const GAP = 0.45;

/** Total width of the row, in meters. */
export const CUTOUT_ROW_WIDTH = CUTOUT_ROW.reduce((sum, entry) => sum + entry.width, 0) +
  GAP * (CUTOUT_ROW.length - 1);

/** The row centered on `centerX` at depth `z`, standing on `groundY`. */
export function cutoutRow(
  centerX: number,
  groundY: number,
  z: number,
  facing: "camera" | "fixed",
): SpawnData[] {
  let left = centerX - CUTOUT_ROW_WIDTH / 2;
  return CUTOUT_ROW.map((entry, index) => {
    const x = left + entry.width / 2;
    left += entry.width + GAP;
    return {
      name: { value: `cutout-${entry.shape}` },
      transform: { position: { x, y: groundY + entry.lift, z } },
      paperCutout: {
        shape: entry.shape,
        size: { x: entry.width, y: entry.height },
        points: entry.shape === "polygon" ? FIR_TREE_POINTS.map((p) => ({ ...p })) : [],
        seed: index + 1,
        color: entry.color,
        facing,
      },
      cutoutMotion: {},
    };
  });
}
