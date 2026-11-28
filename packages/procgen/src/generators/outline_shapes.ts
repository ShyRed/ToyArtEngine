/**
 * The shape builders behind `cutoutOutline@1` (M03 contract §5). Pure, seeded only through the
 * `SeededRandom` they receive.
 *
 * Every builder returns a simple counter-clockwise polygon. Two constructions keep the result simple
 * by design, whatever the jitter:
 *
 * - **Radial** shapes (hill, star) list points by strictly increasing angle around a center, each at
 *   a positive radius, so no two edges can cross.
 * - **Envelope** shapes (cloud, bush) are the upper envelope of overlapping circles over the base,
 *   sampled from right to left, plus the base: an x-monotone polygon, which is simple.
 *
 * `fitToBox` then scales the polygon into `[-width/2, width/2] × [0, height]` with the lowest point
 * at y = 0 (pivot bottom-center).
 *
 * @module
 */

import type { SeededRandom, Vec2 } from "@toyart/core";

/** Corner radius of the rounded rectangle, as a fraction of the smaller side. */
const RECT_CORNER_FRACTION = 0.08;
/** Inner radius of the star relative to its outer radius. */
const STAR_INNER_RADIUS = 0.45;
/** Envelope heights below this (relative to the tallest point) count as touching the base. */
const BASE_EPSILON = 1e-6;
/** Smallest inner circle radius of an envelope shape, as a fraction of the center spacing. */
const MIN_INNER_OVERLAP = 0.8;

/** One circle of an envelope shape (cloud, bush), in shape units before fitting. */
interface Bump {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/** A rounded rectangle with corner radius 8 % of the smaller side; no jitter. */
export function roundedRect(width: number, height: number, points: number): Vec2[] {
  const radius = RECT_CORNER_FRACTION * Math.min(width, height);
  const perCorner = Math.max(2, Math.floor(points / 4));
  const halfWidth = width / 2;
  const corners: readonly [number, number, number][] = [
    [halfWidth - radius, radius, -90], // bottom right
    [halfWidth - radius, height - radius, 0], // top right
    [-halfWidth + radius, height - radius, 90], // top left
    [-halfWidth + radius, radius, 180], // bottom left
  ];
  const outline: Vec2[] = [];
  for (const [centerX, centerY, startDeg] of corners) {
    for (let step = 0; step < perCorner; step++) {
      const angle = ((startDeg + (90 * step) / (perCorner - 1)) * Math.PI) / 180;
      outline.push({
        x: centerX + radius * Math.cos(angle),
        y: centerY + radius * Math.sin(angle),
      });
    }
  }
  return outline;
}

/** A half-ellipse over the base whose radius is jittered by up to ±jitter (smoothed). */
export function hill(random: SeededRandom, points: number, jitter: number): Vec2[] {
  const radii = smoothedJitter(random, points, jitter);
  radii[0] = 1; // the base corners stay on the ground
  radii[points - 1] = 1;
  const outline: Vec2[] = [];
  for (let index = 0; index < points; index++) {
    const angle = (Math.PI * index) / (points - 1);
    outline.push({
      x: Math.cos(angle) * radii[index],
      y: Math.sin(angle) * radii[index],
    });
  }
  return outline;
}

/** A five-point star resting on two points (a four-point star when `points` < 10). */
export function star(random: SeededRandom, points: number, jitter: number): Vec2[] {
  const tips = points >= 10 ? 5 : 4;
  const outline: Vec2[] = [];
  for (let index = 0; index < tips * 2; index++) {
    // Start at the tip right of straight down, so the two lowest tips rest on the base.
    const angle = -Math.PI / 2 + (Math.PI * (index + 1)) / tips;
    const base = index % 2 === 0 ? 1 : STAR_INNER_RADIUS;
    const radius = base * (1 + jitter * (2 * random.float() - 1));
    outline.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  }
  return outline;
}

/** 3–5 overlapping arcs on a flat base. */
export function cloud(random: SeededRandom, points: number, jitter: number): Vec2[] {
  const count = random.int(3, 5);
  const spacing = 2 / (count + 1);
  const radii: number[] = [];
  const heights: number[] = [];
  for (let index = 0; index < count; index++) {
    const middle = 1 - Math.abs((2 * index) / (count - 1) - 1); // 0 at the ends, 1 in the middle
    radii.push(spacing * (0.75 + 0.45 * middle) * (1 + jitter * (2 * random.float() - 1)));
    heights.push(0.25 * spacing * middle);
  }
  return envelope(placeBumps(radii, heights), points);
}

/** 2–3 taller arcs: a rounded bush with steep sides. */
export function bush(random: SeededRandom, points: number, jitter: number): Vec2[] {
  const count = random.int(2, 3);
  const radii: number[] = [];
  const heights: number[] = [];
  for (let index = 0; index < count; index++) {
    const radius = (1 / count + 0.15) * (1 + jitter * (2 * random.float() - 1));
    radii.push(radius);
    // Raised centers: the end circles meet x = ±1 at their center height, so the sides rise steeply.
    heights.push(radius * (0.6 + 0.3 * random.float()));
  }
  return envelope(placeBumps(radii, heights), points);
}

/**
 * Spreads circles evenly so the first touches x = -1 and the last x = 1, then widens any inner circle
 * smaller than {@link MIN_INNER_OVERLAP} of the center spacing, so neighbours always overlap and the
 * envelope never touches the base between the ends.
 */
function placeBumps(radii: readonly number[], heights: readonly number[]): Bump[] {
  const count = radii.length;
  const first = -1 + radii[0];
  const last = 1 - radii[count - 1];
  const step = (last - first) / (count - 1);
  return radii.map((radius, index) => {
    const inner = index > 0 && index < count - 1;
    return {
      x: first + index * step,
      y: heights[index],
      radius: inner ? Math.max(radius, MIN_INNER_OVERLAP * step) : Math.max(radius, 0.5 * step),
    };
  });
}

/**
 * Scales a polygon into `[-width/2, width/2] × [0, height]`: the lowest point lands on y = 0, the
 * highest on `height`, and the wider side on ±width/2 (centered on x = 0).
 */
export function fitToBox(outline: readonly Vec2[], width: number, height: number): Vec2[] {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of outline) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const centerX = (minX + maxX) / 2;
  const scaleX = width / Math.max(maxX - minX, 1e-9);
  const scaleY = height / Math.max(maxY - minY, 1e-9);
  return outline.map((point) => ({
    x: clamp((point.x - centerX) * scaleX, -width / 2, width / 2),
    y: clamp((point.y - minY) * scaleY, 0, height),
  }));
}

/** The upper envelope of `bumps` over x in [-1, 1], plus base corners where it leaves the ground. */
function envelope(bumps: readonly Bump[], points: number): Vec2[] {
  const heightAt = (x: number): number => {
    let top = 0;
    for (const bump of bumps) {
      const dx = x - bump.x;
      if (Math.abs(dx) < bump.radius) {
        top = Math.max(top, bump.y + Math.sqrt(bump.radius * bump.radius - dx * dx));
      }
    }
    return top;
  };
  const rightHeight = heightAt(1);
  const leftHeight = heightAt(-1);
  const corners = (rightHeight > BASE_EPSILON ? 1 : 0) + (leftHeight > BASE_EPSILON ? 1 : 0);
  const samples = points - corners;
  const outline: Vec2[] = [];
  if (rightHeight > BASE_EPSILON) outline.push({ x: 1, y: 0 });
  for (let index = 0; index < samples; index++) {
    const x = 1 - (2 * index) / (samples - 1);
    outline.push({ x, y: heightAt(x) });
  }
  if (leftHeight > BASE_EPSILON) outline.push({ x: -1, y: 0 });
  return outline;
}

/** `count` radius factors 1 ± jitter, averaged with their neighbours so the outline stays smooth. */
function smoothedJitter(random: SeededRandom, count: number, jitter: number): number[] {
  const raw: number[] = [];
  for (let index = 0; index < count; index++) raw.push(2 * random.float() - 1);
  const smooth: number[] = [];
  for (let index = 0; index < count; index++) {
    const previous = raw[Math.max(0, index - 1)];
    const next = raw[Math.min(count - 1, index + 1)];
    smooth.push(1 + jitter * (previous + 2 * raw[index] + next) / 4);
  }
  return smooth;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
