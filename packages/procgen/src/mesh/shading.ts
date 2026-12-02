/**
 * Per-vertex shade helpers (PROC-05; M11 contract §3.4): the principles.md vertical gradient and
 * a cheap vertex AO. Both multiply `shade` and return a new mesh.
 *
 * @module
 */

import type { MeshData } from "./mesh_data.ts";

/** Gradient lightness offsets of principles.md §6: top +0.06, bottom −0.10. */
export const VERTICAL_GRADIENT_DEFAULTS = { top: 0.06, bottom: -0.10 } as const;
/** Vertex AO defaults: strength 0.35, ground band 0.3 m. */
export const VERTEX_AO_DEFAULTS = { strength: 0.35, aoHeight: 0.3 } as const;
/** Shade stays within this range (MeshData.shade). */
const SHADE_MIN = 0.5;
const SHADE_MAX = 1.5;

/**
 * shade × (1 + lerp(bottom, top, normalized height)); the height range defaults to the mesh's
 * own Y extent.
 */
export function applyVerticalGradient(
  mesh: MeshData,
  o: { top?: number; bottom?: number; minY?: number; maxY?: number } = {},
): MeshData {
  const top = o.top ?? VERTICAL_GRADIENT_DEFAULTS.top;
  const bottom = o.bottom ?? VERTICAL_GRADIENT_DEFAULTS.bottom;
  const p = mesh.positions;
  let minY = o.minY ?? Infinity;
  let maxY = o.maxY ?? -Infinity;
  if (o.minY === undefined || o.maxY === undefined) {
    for (let i = 1; i < p.length; i += 3) {
      if (o.minY === undefined) minY = Math.min(minY, p[i]);
      if (o.maxY === undefined) maxY = Math.max(maxY, p[i]);
    }
  }
  const span = maxY - minY;
  const shade = new Float32Array(mesh.shade.length);
  for (let v = 0; v < shade.length; v++) {
    const t = span > 1e-9 ? clamp01((p[v * 3 + 1] - minY) / span) : 0.5;
    shade[v] = clampShade(mesh.shade[v] * (1 + bottom + (top - bottom) * t));
  }
  return { ...mesh, shade };
}

/**
 * Cheap vertex AO: darkens vertices near the ground (y < aoHeight) and facing down; `strength`
 * 0..1 (default 0.35) multiplies shade.
 */
export function applyVertexAo(
  mesh: MeshData,
  o: { strength?: number; aoHeight?: number } = {},
): MeshData {
  const strength = clamp01(o.strength ?? VERTEX_AO_DEFAULTS.strength);
  const aoHeight = Math.max(1e-6, o.aoHeight ?? VERTEX_AO_DEFAULTS.aoHeight);
  const shade = new Float32Array(mesh.shade.length);
  for (let v = 0; v < shade.length; v++) {
    const ground = clamp01(1 - mesh.positions[v * 3 + 1] / aoHeight);
    const down = Math.max(0, -mesh.normals[v * 3 + 1]);
    const occlusion = clamp01(0.7 * ground + 0.3 * down);
    shade[v] = clampShade(mesh.shade[v] * (1 - strength * occlusion));
  }
  return { ...mesh, shade };
}

/** Gradient then AO with the defaults: the usual finish of a generated part. */
export function applyToyShading(mesh: MeshData): MeshData {
  return applyVertexAo(applyVerticalGradient(mesh));
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function clampShade(value: number): number {
  return value < SHADE_MIN ? SHADE_MIN : value > SHADE_MAX ? SHADE_MAX : value;
}
