/**
 * The CPU rasterizer of the procgen preview (DEV-24, M11 §14.1, ADR 0081): z-buffered triangles,
 * vertex colors from the Style Preset palette times the generated shade, a three-band toon ramp on
 * N·L with the key light, a darker silhouette edge from depth discontinuities, and an orthographic
 * view framed on the bounds. Rendered at {@link SUPERSAMPLE}× and box-filtered down.
 *
 * Deterministic: only arithmetic in a fixed order, so the same scene gives the same bytes.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { GeneratedMesh, MeshData } from "@toyart/procgen";
import type { RgbaImage } from "../visual/rgba_image.ts";
import { linearToSrgbByte, type PreviewPalette } from "./preview_palette.ts";
import {
  ExtentBuilder,
  frameExtent,
  type Placement,
  placePoint,
  type PreviewCamera,
} from "./preview_view.ts";

/** Supersampling factor per axis. TUNED. */
export const SUPERSAMPLE = 2;
/** Toon ramp: N·L thresholds and the light factor of each band (lit, mid, shadow). TUNED. */
export const TOON_RAMP = Object.freeze({
  litAbove: 0.45,
  midAbove: 0.05,
  lit: 1,
  mid: 0.82,
  shadow: 0.64,
  /** How far the shadow band leans toward the preset's shadow tint. */
  shadowTint: 0.35,
});
/** Depth step (fraction of the scene's depth range) that draws a silhouette edge. TUNED. */
export const EDGE_DEPTH_STEP = 0.04;
/** How far an edge pixel leans toward `ink`. TUNED. */
export const EDGE_INK = 0.6;

/** A mesh drawn at one or more placements. */
export interface SceneItem {
  readonly mesh: GeneratedMesh;
  readonly placements: readonly Placement[];
}

/** What {@link rasterize} draws with. */
export interface RasterizeOptions {
  /** Output width and height, pixels. */
  readonly size: number;
  readonly camera: PreviewCamera;
  /** Unit vector toward the key light. */
  readonly light: Vec3;
  readonly palette: PreviewPalette;
}

/** The working buffers of one render, at the supersampled resolution. */
interface Target {
  readonly size: number;
  readonly color: Float32Array;
  readonly depth: Float32Array;
}

/** Projection of world points into target pixels and depth. */
interface Projection {
  readonly camera: PreviewCamera;
  readonly scale: number;
  readonly centerRight: number;
  readonly centerUp: number;
  readonly half: number;
}

/** Draws `items` into an opaque RGBA image of `options.size` px. */
export function rasterize(items: readonly SceneItem[], options: RasterizeOptions): RgbaImage {
  const size = options.size * SUPERSAMPLE;
  const extents = new ExtentBuilder(options.camera);
  for (const item of items) {
    for (const placement of item.placements) extents.addBounds(item.mesh.bounds, placement);
  }
  const extent = extents.build();
  const frame = frameExtent(extent, size);
  const projection: Projection = { camera: options.camera, ...frame, half: size / 2 };
  const target: Target = {
    size,
    color: new Float32Array(size * size * 3),
    depth: new Float32Array(size * size).fill(Infinity),
  };
  for (const item of items) {
    for (const placement of item.placements) {
      for (const part of item.mesh.parts) drawPart(target, projection, part, placement, options);
    }
  }
  const edgeStep = Math.max(extent.maxDepth - extent.minDepth, 1e-3) * EDGE_DEPTH_STEP;
  return resolve(target, options, edgeStep);
}

/** Projects, lights and draws every triangle of one placed part. */
function drawPart(
  target: Target,
  projection: Projection,
  part: MeshData,
  placement: Placement,
  options: RasterizeOptions,
): void {
  const count = part.positions.length / 3;
  const screen = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const point = { x: 0, y: 0, z: 0 };
  const { camera, scale, centerRight, centerUp, half } = projection;
  const slotColors = part.slots.map((slot) => options.palette.color(slot));
  const cos = Math.cos(placement.yaw);
  const sin = Math.sin(placement.yaw);
  for (let v = 0; v < count; v++) {
    const p = v * 3;
    placePoint(point, placement, part.positions[p], part.positions[p + 1], part.positions[p + 2]);
    const right = point.x * camera.right.x + point.y * camera.right.y + point.z * camera.right.z;
    const up = point.x * camera.up.x + point.y * camera.up.y + point.z * camera.up.z;
    screen[p] = half + (right - centerRight) * scale;
    screen[p + 1] = half - (up - centerUp) * scale;
    screen[p + 2] = point.x * camera.forward.x + point.y * camera.forward.y +
      point.z * camera.forward.z;
    const nx = part.normals[p];
    const nz = part.normals[p + 2];
    normals[p] = cos * nx + sin * nz;
    normals[p + 1] = part.normals[p + 1];
    normals[p + 2] = -sin * nx + cos * nz;
    const base = slotColors[part.slotIndices[v]];
    const shade = part.shade[v];
    colors[p] = base[0] * shade;
    colors[p + 1] = base[1] * shade;
    colors[p + 2] = base[2] * shade;
  }
  const { indices } = part;
  for (let t = 0; t < indices.length; t += 3) {
    drawTriangle(
      target,
      options,
      screen,
      normals,
      colors,
      indices[t],
      indices[t + 1],
      indices[t + 2],
    );
  }
}

/** Rasterizes one triangle with barycentric interpolation (orthographic: affine is exact). */
function drawTriangle(
  target: Target,
  options: RasterizeOptions,
  screen: Float32Array,
  normals: Float32Array,
  colors: Float32Array,
  i0: number,
  i1: number,
  i2: number,
): void {
  const a = i0 * 3, b = i1 * 3, c = i2 * 3;
  const ax = screen[a], ay = screen[a + 1];
  const bx = screen[b], by = screen[b + 1];
  const cx = screen[c], cy = screen[c + 1];
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(area) < 1e-9) return;
  const size = target.size;
  const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const maxX = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx)));
  const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
  const maxY = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)));
  const { camera } = options;
  const forward = camera.forward;
  for (let y = minY; y <= maxY; y++) {
    const py = y + 0.5;
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
      const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const depth = w0 * screen[a + 2] + w1 * screen[b + 2] + w2 * screen[c + 2];
      const pixel = y * size + x;
      if (depth >= target.depth[pixel]) continue;
      target.depth[pixel] = depth;
      let nx = w0 * normals[a] + w1 * normals[b] + w2 * normals[c];
      let ny = w0 * normals[a + 1] + w1 * normals[b + 1] + w2 * normals[c + 1];
      let nz = w0 * normals[a + 2] + w1 * normals[b + 2] + w2 * normals[c + 2];
      const length = Math.hypot(nx, ny, nz) || 1;
      // Two-sided lighting: a normal facing away from the camera is flipped.
      const facing = nx * forward.x + ny * forward.y + nz * forward.z > 0 ? -1 : 1;
      nx *= facing / length;
      ny *= facing / length;
      nz *= facing / length;
      const lambert = nx * options.light.x + ny * options.light.y + nz * options.light.z;
      const out = pixel * 3;
      for (let channel = 0; channel < 3; channel++) {
        const base = w0 * colors[a + channel] + w1 * colors[b + channel] +
          w2 * colors[c + channel];
        target.color[out + channel] = toon(base, lambert, options.palette.shadowTint[channel]);
      }
    }
  }
}

/** The three-band toon ramp on N·L for one channel. */
function toon(base: number, lambert: number, shadowTint: number): number {
  if (lambert >= TOON_RAMP.litAbove) return base * TOON_RAMP.lit;
  if (lambert >= TOON_RAMP.midAbove) return base * TOON_RAMP.mid;
  const tint = 1 + (shadowTint - 1) * TOON_RAMP.shadowTint;
  return base * TOON_RAMP.shadow * tint;
}

/** Edges, background and the box filter down to the output size, as sRGB bytes. */
function resolve(target: Target, options: RasterizeOptions, edgeStep: number): RgbaImage {
  const { size, color, depth } = target;
  const background = options.palette.background;
  const ink = options.palette.ink;
  const lit = new Float32Array(size * size * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pixel = y * size + x;
      const out = pixel * 3;
      if (depth[pixel] === Infinity) {
        lit[out] = background[0];
        lit[out + 1] = background[1];
        lit[out + 2] = background[2];
        continue;
      }
      const edge = isEdge(depth, size, x, y, edgeStep);
      for (let channel = 0; channel < 3; channel++) {
        const value = color[out + channel];
        lit[out + channel] = edge ? value + (ink[channel] - value) * EDGE_INK : value;
      }
    }
  }
  const outSize = options.size;
  const rgba = new Uint8Array(outSize * outSize * 4);
  const samples = SUPERSAMPLE * SUPERSAMPLE;
  for (let y = 0; y < outSize; y++) {
    for (let x = 0; x < outSize; x++) {
      const out = (y * outSize + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        let sum = 0;
        for (let sy = 0; sy < SUPERSAMPLE; sy++) {
          for (let sx = 0; sx < SUPERSAMPLE; sx++) {
            const source = ((y * SUPERSAMPLE + sy) * size + x * SUPERSAMPLE + sx) * 3;
            sum += lit[source + channel];
          }
        }
        rgba[out + channel] = linearToSrgbByte(sum / samples);
      }
      rgba[out + 3] = 255;
    }
  }
  return { width: outSize, height: outSize, rgba };
}

/**
 * True when a neighbour within {@link SUPERSAMPLE} pixels (so about one output pixel) is
 * background or farther by more than `edgeStep`: the near side of a depth discontinuity.
 */
function isEdge(
  depth: Float32Array,
  size: number,
  x: number,
  y: number,
  edgeStep: number,
): boolean {
  const limit = depth[y * size + x] + edgeStep;
  for (let offset = 1; offset <= SUPERSAMPLE; offset++) {
    if (x - offset >= 0 && depth[y * size + x - offset] > limit) return true;
    if (x + offset < size && depth[y * size + x + offset] > limit) return true;
    if (y - offset >= 0 && depth[(y - offset) * size + x] > limit) return true;
    if (y + offset < size && depth[(y + offset) * size + x] > limit) return true;
  }
  return false;
}
