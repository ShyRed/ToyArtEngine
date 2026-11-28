/**
 * The outline polygon of a `paperCutout` (REN-14, M03 contract §9.1). Pure apart from running the
 * `cutoutOutline` Generator.
 *
 * - `polygon`: the authored points (counter-clockwise order enforced). An invalid polygon (TAE2010:
 *   < 3 or > 64 points, self-intersecting, zero area) falls back to the `rect` of `size`.
 * - Every other shape comes from the `cutoutOutline` Generator with `deriveSeed(seed, "cutout")`,
 *   `size` clamped to 0.01 m first; sizes outside the Generator's 0.05..200 m range are generated at
 *   the nearest valid size and scaled to the exact size.
 *
 * @module
 */

import { type ComponentData, deriveSeed, type Vec2 } from "@toyart/core";
import type { GeneratorRegistry } from "@toyart/procgen";
import type { PaperCutout } from "../components/paper_cutout.ts";
import { clampCutoutSize } from "./cutout_params.ts";
import { counterClockwise, cutoutPolygonProblem } from "./cutout_polygon.ts";

/** `paperCutout` Component data. */
export type PaperCutoutData = ComponentData<typeof PaperCutout>;

/** The Generator's size range, in meters. */
const GENERATOR_MIN_SIZE = 0.05;
const GENERATOR_MAX_SIZE = 200;
/** Outline points of generated shapes. */
const GENERATED_POINTS = 24;

/** The outline of a cutout and, when the authored polygon was rejected, why (TAE2010). */
export interface CutoutOutline {
  readonly points: readonly Readonly<Vec2>[];
  /** The TAE2010 reason when a polygon fell back to `rect`, else null. */
  readonly problem: string | null;
  /** Height of the card in meters (highest point; the lowest is 0). */
  readonly height: number;
}

/** Resolves a cutout's outline (see the module doc). */
export function cutoutOutlineOf(
  cutout: Readonly<PaperCutoutData>,
  generators: GeneratorRegistry,
): CutoutOutline {
  if (cutout.shape === "polygon") {
    const problem = cutoutPolygonProblem(cutout.points);
    if (problem === null) {
      const points = counterClockwise(cutout.points);
      return { points, problem, height: Math.max(...points.map((point) => point.y)) };
    }
    return { ...generated(cutout, "rect", generators), problem };
  }
  return { ...generated(cutout, cutout.shape, generators), problem: null };
}

function generated(
  cutout: Readonly<PaperCutoutData>,
  kind: "rect" | "hill" | "cloud" | "bush" | "star",
  generators: GeneratorRegistry,
): { points: readonly Readonly<Vec2>[]; height: number } {
  const width = clampCutoutSize(cutout.size.x);
  const height = clampCutoutSize(cutout.size.y);
  const generatorWidth = clampGeneratorSize(width);
  const generatorHeight = clampGeneratorSize(height);
  const points = generators.run<Vec2[]>("cutoutOutline", deriveSeed(cutout.seed, "cutout"), {
    kind,
    width: generatorWidth,
    height: generatorHeight,
    points: GENERATED_POINTS,
  });
  if (generatorWidth === width && generatorHeight === height) return { points, height };
  const scaleX = width / generatorWidth;
  const scaleY = height / generatorHeight;
  return { points: points.map((p) => ({ x: p.x * scaleX, y: p.y * scaleY })), height };
}

function clampGeneratorSize(value: number): number {
  return Math.min(GENERATOR_MAX_SIZE, Math.max(GENERATOR_MIN_SIZE, value));
}
