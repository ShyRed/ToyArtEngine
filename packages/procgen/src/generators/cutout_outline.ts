/**
 * Generator `cutoutOutline@1` (M03 contract §5): Paper Cutout outlines for the generated shapes.
 *
 * Output: a simple counter-clockwise polygon (`Vec2[]`, at most `points` vertices) with its pivot at
 * the bottom center: the lowest y is 0, the highest is `height`, and x spans `[-width/2, width/2]`.
 *
 * - `hill`: a half-ellipse with a jittered radius.
 * - `cloud`: 3–5 overlapping arcs on a flat base.
 * - `bush`: 2–3 taller arcs with steep sides.
 * - `star`: a five-point star resting on two tips (four points when `points` < 10).
 * - `rect`: a rounded rectangle, corner radius 8 % of the smaller side (seed and jitter unused).
 *
 * @module
 */

import { field, SeededRandom, type Vec2 } from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import { bush, cloud, fitToBox, hill, roundedRect, star } from "./outline_shapes.ts";

/** Simple CCW polygon with at most `points` vertices, pivot at bottom-center (lowest y = 0). */
export const cutoutOutline = defineGenerator({
  name: "cutoutOutline",
  version: 1,
  doc: "Paper Cutout outline polygon (hill, cloud, bush, star, rect), pivot at bottom-center.",
  params: {
    kind: field.enum(["hill", "cloud", "bush", "star", "rect"], { default: "rect" }),
    width: field.number({ default: 4, min: 0.05, max: 200, unit: "m" }),
    height: field.number({ default: 2, min: 0.05, max: 200, unit: "m" }),
    points: field.integer({ default: 24, min: 8, max: 64 }),
    jitter: field.number({ default: 0.08, min: 0, max: 0.3 }),
  },
  run(seed, params): Vec2[] {
    const { kind, width, height, points, jitter } = params;
    if (kind === "rect") return roundedRect(width, height, points);
    const random = new SeededRandom(seed);
    const shape = kind === "hill"
      ? hill(random, points, jitter)
      : kind === "cloud"
      ? cloud(random, points, jitter)
      : kind === "bush"
      ? bush(random, points, jitter)
      : star(random, points, jitter);
    return fitToBox(shape, width, height);
  },
});
