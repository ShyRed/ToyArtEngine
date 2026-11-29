/**
 * Geometry builders of the procedural toys (M04 §11.6): lathe profiles (capsule bodies with real
 * bevels, spheres, shafts) and rounded boxes, written into plain number arrays that
 * `toy_document.ts` turns into glTF accessors. Pure and deterministic: same input, same numbers.
 *
 * @module
 */

/** Three numbers (x, y, z), meters in model-root space. */
export type Vec3Tuple = readonly [number, number, number];

/** Up to four bone influences of one vertex: joint indices and weights (summing to 1). */
export interface Influences {
  readonly joints: readonly [number, number, number, number];
  readonly weights: readonly [number, number, number, number];
}

/** Bone influences of a vertex at a bind-pose position. */
export type SkinRule = (x: number, y: number, z: number) => Influences;

/** One primitive under construction: flat attribute arrays plus triangle indices. */
export interface MeshPart {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly joints: number[];
  readonly weights: number[];
  readonly indices: number[];
}

/** An empty part. */
export function createPart(): MeshPart {
  return { positions: [], normals: [], uvs: [], joints: [], weights: [], indices: [] };
}

/** Number of vertices of a part. */
export function vertexCount(part: MeshPart): number {
  return part.positions.length / 3;
}

/** A rule that binds every vertex fully to one joint. */
export function rigid(joint: number): SkinRule {
  const influences: Influences = { joints: [joint, 0, 0, 0], weights: [1, 0, 0, 0] };
  return () => influences;
}

/** One lathe profile point: distance from the axis and height along it (meters). */
export type ProfilePoint = readonly [radius: number, height: number];

/** Smallest radius of a profile pole, so pole normals stay defined. */
const POLE_RADIUS = 1e-4;

/** A sphere profile from the bottom pole to the top pole with `rings` bands. */
export function sphereProfile(radius: number, rings: number): ProfilePoint[] {
  const points: ProfilePoint[] = [];
  for (let i = 0; i <= rings; i++) {
    const angle = -Math.PI / 2 + (i / rings) * Math.PI;
    points.push([Math.max(POLE_RADIUS, Math.cos(angle) * radius), Math.sin(angle) * radius]);
  }
  return points;
}

/**
 * A capsule profile: two quarter-circle caps of `radius` joined by a straight part of
 * `straight` meters, centered on height 0. `rings` bands per cap.
 */
export function capsuleProfile(radius: number, straight: number, rings: number): ProfilePoint[] {
  const points: ProfilePoint[] = [];
  for (let i = 0; i <= rings; i++) {
    const angle = -Math.PI / 2 + (i / rings) * (Math.PI / 2);
    points.push([
      Math.max(POLE_RADIUS, Math.cos(angle) * radius),
      -straight / 2 + Math.sin(angle) * radius,
    ]);
  }
  for (let i = 0; i <= rings; i++) {
    const angle = (i / rings) * (Math.PI / 2);
    points.push([
      Math.max(POLE_RADIUS, Math.cos(angle) * radius),
      straight / 2 + Math.sin(angle) * radius,
    ]);
  }
  return points;
}

/** Options of {@link addLathe}. */
export interface LatheOptions {
  /** Segments around the axis. */
  readonly segments: number;
  /** Center of the profile's height 0 on the axis. */
  readonly center: Vec3Tuple;
  /** Axis the profile turns around (default "y"). */
  readonly axis?: "x" | "y" | "z";
  /** Scale of the height (flattened spheres; default 1). */
  readonly heightScale?: number;
  /** Bone influences per vertex (omit for static meshes). */
  readonly skin?: SkinRule;
  /** Write UVs (u around, v along the profile). */
  readonly uvs?: boolean;
}

/**
 * Maps (around-angle cos/sin times radius, height) to x, y, z for an axis. The three mappings are
 * cyclic, so every axis keeps outward-facing, counter-clockwise triangles.
 */
function axisPoint(axis: "x" | "y" | "z", c: number, h: number, s: number): Vec3Tuple {
  if (axis === "y") return [c, h, s];
  if (axis === "z") return [s, c, h];
  return [h, s, c];
}

/** Turns a profile around an axis and appends the surface (outward normals, CCW triangles). */
export function addLathe(
  part: MeshPart,
  profile: readonly ProfilePoint[],
  options: LatheOptions,
): void {
  const axis = options.axis ?? "y";
  const heightScale = options.heightScale ?? 1;
  const { segments, center } = options;
  const base = vertexCount(part);
  for (let i = 0; i < profile.length; i++) {
    const [radius, height] = profile[i];
    const [r0, h0] = profile[Math.max(0, i - 1)];
    const [r1, h1] = profile[Math.min(profile.length - 1, i + 1)];
    // Profile normal (dh, -dr) in (radius, height) space, corrected for the height scale.
    let normalRadius = (h1 - h0) * heightScale;
    let normalHeight = -(r1 - r0);
    const length = Math.hypot(normalRadius, normalHeight) || 1;
    normalRadius /= length;
    normalHeight /= length;
    for (let s = 0; s <= segments; s++) {
      const angle = (s / segments) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const offset = axisPoint(axis, cos * radius, height * heightScale, sin * radius);
      const x = center[0] + offset[0];
      const y = center[1] + offset[1];
      const z = center[2] + offset[2];
      part.positions.push(x, y, z);
      part.normals.push(
        ...axisPoint(axis, cos * normalRadius, normalHeight, sin * normalRadius),
      );
      if (options.uvs === true) part.uvs.push(s / segments, i / (profile.length - 1));
      if (options.skin !== undefined) {
        const influences = options.skin(x, y, z);
        part.joints.push(...influences.joints);
        part.weights.push(...influences.weights);
      }
    }
  }
  const row = segments + 1;
  for (let i = 0; i < profile.length - 1; i++) {
    for (let s = 0; s < segments; s++) {
      const a = base + i * row + s;
      const b = a + row;
      part.indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
}

/** Options of {@link addRoundedBox}. */
export interface RoundedBoxOptions {
  /** Full size per axis (meters). */
  readonly size: Vec3Tuple;
  /** Center of the box. */
  readonly center: Vec3Tuple;
  /** Bevel radius (meters, at most half the smallest size). */
  readonly radius: number;
  /** Bevel segments per face half; a full 90° edge gets twice as many (default 2). */
  readonly bevelSegments?: number;
  /** Segments of the flat middle of each face side (default 2). */
  readonly flatSegments?: number;
  /** Bone influences per vertex (omit for static meshes). */
  readonly skin?: SkinRule;
}

/**
 * Grid coordinates along one axis of half size `half`: the flat middle split into `flat`
 * segments, plus `bevel` coordinates per side placed at r·tan(φ) so the projected bevel vertices
 * sit at even angles φ in 0..45° (the neighbouring face covers 45..90°).
 */
function axisCoordinates(half: number, radius: number, bevel: number, flat: number): number[] {
  const inner = half - radius;
  const coordinates: number[] = [];
  for (let j = bevel; j >= 1; j--) {
    coordinates.push(-inner - radius * Math.tan((j / bevel) * (Math.PI / 4)));
  }
  for (let j = 0; j <= flat; j++) coordinates.push(-inner + (2 * inner * j) / flat);
  for (let j = 1; j <= bevel; j++) {
    coordinates.push(inner + radius * Math.tan((j / bevel) * (Math.PI / 4)));
  }
  return coordinates;
}

/** The six faces: outward axis and sign, and tangent axes u, v with u × v = outward normal. */
const BOX_FACES: readonly { axis: number; sign: number; u: number; v: number }[] = [
  { axis: 0, sign: 1, u: 1, v: 2 },
  { axis: 0, sign: -1, u: 2, v: 1 },
  { axis: 1, sign: 1, u: 2, v: 0 },
  { axis: 1, sign: -1, u: 0, v: 2 },
  { axis: 2, sign: 1, u: 0, v: 1 },
  { axis: 2, sign: -1, u: 1, v: 0 },
];

/**
 * Appends a box with rounded edges and corners (real bevels, smooth normals) and per-face UVs
 * (0..1 across each face).
 */
export function addRoundedBox(part: MeshPart, options: RoundedBoxOptions): void {
  const bevel = options.bevelSegments ?? 2;
  const flat = options.flatSegments ?? 2;
  const half = options.size.map((s) => s / 2);
  const inner = half.map((h) => h - options.radius);
  const coordinates = half.map((h) => axisCoordinates(h, options.radius, bevel, flat));
  for (const face of BOX_FACES) {
    const base = vertexCount(part);
    const us = coordinates[face.u];
    const vs = coordinates[face.v];
    for (let j = 0; j < vs.length; j++) {
      for (let i = 0; i < us.length; i++) {
        const cube = [0, 0, 0];
        cube[face.axis] = face.sign * half[face.axis];
        cube[face.u] = us[i];
        cube[face.v] = vs[j];
        const delta = cube.map((c, k) => c - Math.min(inner[k], Math.max(-inner[k], c)));
        const length = Math.hypot(delta[0], delta[1], delta[2]);
        const normal = delta.map((d) => d / length);
        const position = normal.map((n, k) =>
          options.center[k] + Math.min(inner[k], Math.max(-inner[k], cube[k])) +
          n * options.radius
        );
        part.positions.push(position[0], position[1], position[2]);
        part.normals.push(normal[0], normal[1], normal[2]);
        part.uvs.push(i / (us.length - 1), 1 - j / (vs.length - 1));
        if (options.skin !== undefined) {
          const influences = options.skin(position[0], position[1], position[2]);
          part.joints.push(...influences.joints);
          part.weights.push(...influences.weights);
        }
      }
    }
    const row = us.length;
    for (let j = 0; j < vs.length - 1; j++) {
      for (let i = 0; i < us.length - 1; i++) {
        const a = base + j * row + i;
        part.indices.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
      }
    }
  }
}
