/**
 * Periodic noise for the Bake Recipe graphs (M21 §11.2): every lattice index is wrapped by its
 * period, so a pattern sampled over uv 0..1 at an integer number of cells tiles without a seam.
 * Seeds enter as a float uniform, so one graph serves every seed (invariant I2).
 *
 * @module
 */

import type { Tsl, TslInput, TslNode } from "../../three_types.ts";

/** What every recipe graph receives (see `bake_graph.ts`). */
export interface BakeGraphContext {
  readonly tsl: Tsl;
  /** 0..1 over one tile. */
  readonly uv: TslNode;
  /** The spec's seed folded into a small float (`bakeSeedValue`). */
  readonly seed: TslNode;
  /** The recipe's first param (`BAKE_RECIPE_INFO` order). */
  readonly a: TslNode;
  /** The recipe's second param. */
  readonly b: TslNode;
  /** Pattern cells per tile, an integer ≥ 1 (`bakeFeatures`). */
  readonly features: TslNode;
}

/**
 * What a recipe graph returns: albedo variation −1..1 (0 = none), height 0..1 (its gradient
 * becomes the normal channels) and cavity 0..1 (1 = open).
 */
export interface BakeGraphOutput {
  readonly albedo: TslNode;
  readonly height: TslNode;
  readonly cavity: TslNode;
}

/** A Bake Recipe graph builder. */
export type BakeRecipeGraph = (context: BakeGraphContext) => BakeGraphOutput;

/** `value` wrapped into 0..period (integer lattice indices stay integers). */
export function wrap(tsl: Tsl, value: TslNode, period: TslInput): TslNode {
  return value.sub(tsl.floor(value.div(period)).mul(period));
}

/** A hash in 0..1 of a wrapped integer lattice point and the seed. */
export function latticeHash(tsl: Tsl, x: TslNode, y: TslNode, seed: TslNode): TslNode {
  return tsl.hash(x.add(y.mul(1031)).add(seed.mul(7919)).add(17));
}

/** Smooth value noise in 0..1 at `p` (lattice units) with periods `px` × `py`. */
export function valueNoise(
  tsl: Tsl,
  p: TslNode,
  px: TslInput,
  py: TslInput,
  seed: TslNode,
): TslNode {
  const { floor, fract, mix } = tsl;
  const cell = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const x0 = wrap(tsl, cell.x, px), x1 = wrap(tsl, cell.x.add(1), px);
  const y0 = wrap(tsl, cell.y, py), y1 = wrap(tsl, cell.y.add(1), py);
  const a = latticeHash(tsl, x0, y0, seed), b = latticeHash(tsl, x1, y0, seed);
  const c = latticeHash(tsl, x0, y1, seed), d = latticeHash(tsl, x1, y1, seed);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

/** Three octaves of {@link valueNoise} on `uv` at `cells` (integer) cells per tile, 0..1. */
export function fbm(tsl: Tsl, uv: TslNode, cells: number, seed: TslNode): TslNode {
  let sum: TslNode = tsl.float(0);
  let weight = 0.5;
  let total = 0;
  for (let octave = 0; octave < 3; octave++) {
    const n = cells * 2 ** octave;
    sum = sum.add(valueNoise(tsl, uv.mul(n), n, n, seed.add(octave * 13)).mul(weight));
    total += weight;
    weight *= 0.5;
  }
  return sum.div(total);
}

/** Nearest and second-nearest feature distances and the nearest cell's hash. */
export interface WorleyResult {
  readonly f1: TslNode;
  readonly f2: TslNode;
  /** 0..1 per cell. */
  readonly id: TslNode;
}

/**
 * Periodic cellular noise on `uv` with `cells` (integer node) cells per tile: one jittered point per
 * cell, distances in cell units, measured with `stretch` (x, y scale of the offset, for strokes).
 */
export function worley(
  tsl: Tsl,
  uv: TslNode,
  cells: TslNode,
  seed: TslNode,
  stretch: readonly [number, number] = [1, 1],
): WorleyResult {
  const { floor, length, min, select, vec2 } = tsl;
  const p = uv.mul(cells);
  const cell = floor(p);
  const distances: TslNode[] = [];
  const ids: TslNode[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = cell.x.add(dx), cy = cell.y.add(dy);
      const wx = wrap(tsl, cx, cells), wy = wrap(tsl, cy, cells);
      const jx = latticeHash(tsl, wx, wy, seed);
      const jy = latticeHash(tsl, wx, wy, seed.add(101));
      const point = vec2(cx.add(jx.mul(0.8).add(0.1)), cy.add(jy.mul(0.8).add(0.1)));
      const offset = point.sub(p).mul(vec2(stretch[0], stretch[1]));
      distances.push(length(offset));
      ids.push(latticeHash(tsl, wx, wy, seed.add(211)));
    }
  }
  let f1 = distances[0];
  for (const d of distances.slice(1)) f1 = min(f1, d);
  let f2: TslNode = tsl.float(9);
  let id: TslNode = tsl.float(0);
  distances.forEach((d, i) => {
    const nearest = d.lessThan(f1.add(1e-6));
    f2 = min(f2, select(nearest, 9, d));
    id = select(nearest, ids[i], id);
  });
  return { f1, f2, id };
}
