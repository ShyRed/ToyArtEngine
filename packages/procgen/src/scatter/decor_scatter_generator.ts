/**
 * Generator `decorScatter@1` (PROC-11; M11 contract §8): Poisson-disc points for grass, flowers
 * and decor, thinned by avoid shapes, density, clumping and a point budget.
 *
 * @module
 */

import { deriveSeed, field, layoutCellAt, type LayoutGrid, SeededRandom } from "@toyart/core";
import {
  CHUNK_CENTRE_OFFSET,
  firstLayout,
  isWalkableCell,
} from "../critical/critical_recipe_input.ts";
import { defineGenerator } from "../generator.ts";
import { valueNoise2 } from "../mesh/noise.ts";
import type { RecipeInput, ScatterPoints } from "../recipes/recipe_document.ts";
import { objectSeed } from "../seeds/seed_hierarchy.ts";
import { insideAnyAvoidShape } from "./avoid_shapes.ts";
import { poissonDisc } from "./poisson_disc.ts";

/** Area when no input is given (the RecipeInput default). */
const DEFAULT_SIZE = { x: 64, y: 64 } as const;
/** Width of the clumping threshold's soft band (TUNED). */
const CLUMP_SOFTNESS = 0.2;

/**
 * `decorScatter@1`: Poisson-disc points (Bridson, k = 30) within `input.size` minus `margin` on
 * every side. Then, in generation order: points inside an avoid shape grown by
 * `minDistance / 2` are removed; `density < 1` keeps points with rank < density; `clumping > 0`
 * keeps a point where seeded value noise at `clumpScale` exceeds `clumping` (soft threshold); when
 * more than `maxPoints` remain, the `maxPoints` lowest ranks are kept. A point's rank is uniform
 * [0, 1) from its seed (`objectSeed(seed, generation index)`).
 *
 * Params (default, range): `minDistance` m 0.1..20 (1), `density` 0..1 (1), `clumping` 0..1 (0),
 * `clumpScale` m 1..64 (8), `margin` m 0..10 (0.5), `maxPoints` 1..20000 (5000), and (M12 §12.2)
 * `onLayout` ("any"): with a layout in `input.critical`, "avoid" drops points on walkable cells
 * (floor, corridor, door) and "only" keeps only those; "any" ignores the layout. The check runs
 * with the avoid shapes, before density and clumping.
 */
export const decorScatter = defineGenerator({
  name: "decorScatter",
  version: 1,
  doc: "Poisson-disc decor points with ranks, thinned by avoid shapes, density and clumping.",
  output: "points",
  params: {
    minDistance: field.number({ default: 1, min: 0.1, max: 20, unit: "m", doc: "Point spacing." }),
    density: field.number({ default: 1, min: 0, max: 1, doc: "Share of points kept by rank." }),
    clumping: field.number({ default: 0, min: 0, max: 1, doc: "Noise threshold for clumps." }),
    clumpScale: field.number({ default: 8, min: 1, max: 64, unit: "m", doc: "Clump noise size." }),
    margin: field.number({ default: 0.5, min: 0, max: 10, unit: "m", doc: "Border kept empty." }),
    maxPoints: field.integer({ default: 5000, min: 1, max: 20000, doc: "Point budget." }),
    onLayout: field.enum(["any", "avoid", "only"], {
      default: "any",
      doc: 'With a critical layout: "avoid" walkable cells, "only" on walkable cells, or "any".',
    }),
  },
  run(seed, params, input: Partial<RecipeInput> | undefined): ScatterPoints {
    const size = input?.size ?? DEFAULT_SIZE;
    const avoid = input?.avoid ?? [];
    const candidates = poissonDisc(new SeededRandom(deriveSeed(seed, "poisson")), {
      width: size.x - 2 * params.margin,
      depth: size.y - 2 * params.margin,
      minDistance: params.minDistance,
    });
    const noiseSeed = deriveSeed(seed, "clumping");
    const layout = params.onLayout === "any" ? undefined : firstLayout(input?.critical);
    const kept: number[] = [];
    const ranks: number[] = [];
    for (let i = 0; i < candidates.length / 2; i++) {
      const x = candidates[i * 2], z = candidates[i * 2 + 1];
      const random = new SeededRandom(objectSeed(seed, i));
      const rank = random.float();
      if (insideAnyAvoidShape(x, z, avoid, params.minDistance / 2)) continue;
      if (layout !== undefined && !layoutAllows(layout, params.onLayout, x, z)) continue;
      if (params.density < 1 && rank >= params.density) continue;
      if (params.clumping > 0) {
        const noise = (valueNoise2(noiseSeed, x / params.clumpScale, z / params.clumpScale) + 1) /
          2;
        const threshold = params.clumping + (random.float() - 0.5) * CLUMP_SOFTNESS;
        if (noise <= threshold) continue;
      }
      kept.push(i);
      ranks.push(rank);
    }
    const chosen = withinBudget(ranks, params.maxPoints);
    const positions = new Float32Array(chosen.length * 2);
    const outRanks = new Float32Array(chosen.length);
    chosen.forEach((k, j) => {
      positions[j * 2] = candidates[kept[k] * 2];
      positions[j * 2 + 1] = candidates[kept[k] * 2 + 1];
      outRanks[j] = ranks[k];
    });
    return { positions, ranks: outRanks };
  },
});

/** `onLayout` for a Recipe-local point: "only" needs a walkable cell, "avoid" anything else. */
function layoutAllows(layout: LayoutGrid, onLayout: string, x: number, z: number): boolean {
  const walkable = isWalkableCell(
    layoutCellAt(layout, x + CHUNK_CENTRE_OFFSET, z + CHUNK_CENTRE_OFFSET),
  );
  return onLayout === "only" ? walkable : !walkable;
}

/** Indices of the `budget` lowest ranks (ties by index), in their original order. */
function withinBudget(ranks: readonly number[], budget: number): number[] {
  const all = ranks.map((_, i) => i);
  if (ranks.length <= budget) return all;
  const byRank = [...all].sort((a, b) => ranks[a] - ranks[b] || a - b);
  const keep = new Set(byRank.slice(0, budget));
  return all.filter((i) => keep.has(i));
}
