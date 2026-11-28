/**
 * Generator `scatterPoints@1` (M03 contract §5): jittered-grid points for cosmetic scatter (felt
 * tufts, §9.4).
 *
 * The rectangle `[-width/2, width/2] × [-depth/2, depth/2]` is split into a grid of cells about
 * `1/√density` wide (column and row counts rounded, so the count tracks `density × area`). Each cell
 * gets one point at its center plus a seeded offset of up to ±jitter/2 of the cell. A point closer
 * than `minDistance` to an accepted neighbour is moved again (up to {@link MAX_ATTEMPTS} times) and
 * dropped when it still collides. Points come out in row-major order (rows along depth, columns
 * along width), as `{ x, y }` with `y` the depth coordinate.
 *
 * @module
 */

import { field, SeededRandom, type Vec2 } from "@toyart/core";
import { defineGenerator } from "../generator.ts";

/** Tries per cell before a colliding point is dropped. */
const MAX_ATTEMPTS = 4;

/** Points in [−w/2, w/2] × [−d/2, d/2], row-major. */
export const scatterPoints = defineGenerator({
  name: "scatterPoints",
  version: 1,
  doc: "Jittered-grid points over a rectangle, rejected below minDistance, row-major.",
  params: {
    width: field.number({ default: 8, min: 0, unit: "m" }),
    depth: field.number({ default: 8, min: 0, unit: "m" }),
    density: field.number({ default: 2, min: 0, max: 100 }),
    minDistance: field.number({ default: 0.15, min: 0, unit: "m" }),
    jitter: field.number({ default: 0.8, min: 0, max: 1 }),
  },
  run(seed, params): Vec2[] {
    const { width, depth, density, minDistance, jitter } = params;
    if (density <= 0 || width <= 0 || depth <= 0) return [];
    const nominalCell = 1 / Math.sqrt(density);
    const columns = Math.max(1, Math.round(width / nominalCell));
    const rows = Math.max(1, Math.round(depth / nominalCell));
    const cellWidth = width / columns;
    const cellDepth = depth / rows;
    const random = new SeededRandom(seed);
    // The accepted point per cell (or undefined), for the neighbour checks.
    const accepted: (Vec2 | undefined)[] = new Array(columns * rows);
    const reachX = Math.ceil(minDistance / cellWidth);
    const reachY = Math.ceil(minDistance / cellDepth);
    const points: Vec2[] = [];

    const collides = (point: Vec2, row: number, column: number): boolean => {
      for (let r = Math.max(0, row - reachY); r <= Math.min(rows - 1, row + reachY); r++) {
        for (
          let c = Math.max(0, column - reachX);
          c <= Math.min(columns - 1, column + reachX);
          c++
        ) {
          const other = accepted[r * columns + c];
          if (other === undefined) continue;
          if (Math.hypot(other.x - point.x, other.y - point.y) < minDistance) return true;
        }
      }
      return false;
    };

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const centerX = -width / 2 + (column + 0.5) * cellWidth;
        const centerY = -depth / 2 + (row + 0.5) * cellDepth;
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
          const point = {
            x: centerX + (random.float() - 0.5) * jitter * cellWidth,
            y: centerY + (random.float() - 0.5) * jitter * cellDepth,
          };
          if (collides(point, row, column)) continue;
          accepted[row * columns + column] = point;
          points.push(point);
          break;
        }
      }
    }
    return points;
  },
});
