/**
 * The Open World setting (`settings.openWorld`, Level format v5, M13 contract §4, ADR 0086): a Level
 * with this setting is an Open World that streams Chunks around each Player. This module checks the
 * format (TAE7503, every problem at once) and fills the defaults.
 *
 * Document form: `{ rings?: { simulate?, render?, lowDetail? }, bounds?: { minX, minZ, maxX, maxZ }
 * | null, seaLevel?: number | null } | null`. Missing values take their defaults.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { isRecord } from "../entities/document_data.ts";
import { worldErrors } from "../world_errors.ts";
import type { LevelDocument } from "./level_document.ts";

/** Streaming Ring radii in Chunks (Chebyshev), 0 ≤ simulate ≤ render ≤ lowDetail ≤ 16. */
export interface StreamingRingRadii {
  /** Chunks with colliders and simulation around the ring centre. */
  readonly simulate: number;
  /** Chunks with full content drawn around the ring centre. */
  readonly render: number;
  /** Chunks drawn from a low-detail terrain summary around the ring centre. */
  readonly lowDetail: number;
}

/** Inclusive Chunk Key range; min ≤ max per axis. */
export interface ChunkBounds {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

/** A Level's settings.openWorld: the Level is an Open World (ADR 0086). */
export interface OpenWorldSetting {
  /** Default {@link DEFAULT_STREAMING_RINGS}. */
  readonly rings: StreamingRingRadii;
  /** Default null (unbounded). */
  readonly bounds: ChunkBounds | null;
  /** m; a camera-following water surface at this height; default null (no sea). */
  readonly seaLevel: number | null;
}

/** The default Streaming Ring radii: simulate 1, render 3, low-detail 6 Chunks. */
export const DEFAULT_STREAMING_RINGS: StreamingRingRadii = Object.freeze({
  simulate: 1,
  render: 3,
  lowDetail: 6,
});

/** Largest ring radius in Chunks. */
export const MAX_STREAMING_RING_RADIUS = 16;

/** The ring keys, innermost first. */
const RING_KEYS = ["simulate", "render", "lowDetail"] as const;

/** The bounds keys. */
const BOUNDS_KEYS = ["minX", "minZ", "maxX", "maxZ"] as const;

/**
 * Checks a Level's `settings.openWorld` (absent or null is valid: not an Open World) and pushes one
 * problem per finding, each message starting with "TAE7503:". Needs the whole Level body: an Open
 * World requires `settings.recipe` and its home Chunk (`chunk`) inside `bounds`.
 */
export function checkOpenWorldSetting(
  level: Readonly<Record<string, unknown>>,
  problems: ValidationProblem[],
): void {
  const settings = isRecord(level.settings) ? level.settings : {};
  const value = settings.openWorld;
  if (value === undefined || value === null) return;
  const path = "settings.openWorld";
  const push = (at: string, message: string) =>
    problems.push({ path: at, message: `TAE7503: ${message}` });
  if (!isRecord(value)) {
    push(path, "`settings.openWorld` must be { rings?, bounds?, seaLevel? } or null");
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== "rings" && key !== "bounds" && key !== "seaLevel") {
      push(`${path}.${key}`, `unknown key "${key}"`);
    }
  }
  checkRings(value.rings, `${path}.rings`, push);
  const bounds = checkBounds(value.bounds, `${path}.bounds`, push);
  const seaLevel = value.seaLevel;
  if (
    seaLevel !== undefined && seaLevel !== null &&
    (typeof seaLevel !== "number" || !Number.isFinite(seaLevel))
  ) {
    push(`${path}.seaLevel`, "seaLevel must be a finite number of metres or null");
  }
  if (settings.recipe === undefined || settings.recipe === null) {
    push("settings.recipe", "an Open World needs `settings.recipe` (its terrain runs per Chunk)");
  }
  if (bounds !== null) {
    const chunk = isRecord(level.chunk) ? level.chunk : { x: 0, z: 0 };
    const x = Number(chunk.x ?? 0);
    const z = Number(chunk.z ?? 0);
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) {
      push("chunk", `the home Chunk (${x}, ${z}) must lie inside settings.openWorld.bounds`);
    }
  }
}

/** `rings`: absent, or an object of integer radii 0..16 in non-decreasing order. */
function checkRings(value: unknown, path: string, push: (at: string, m: string) => void): void {
  if (value === undefined) return;
  if (!isRecord(value)) {
    push(path, "rings must be { simulate?, render?, lowDetail? }");
    return;
  }
  for (const key of Object.keys(value)) {
    if (!(RING_KEYS as readonly string[]).includes(key)) {
      push(`${path}.${key}`, `unknown key "${key}"`);
    }
  }
  let ok = true;
  for (const key of RING_KEYS) {
    const radius = value[key];
    if (radius === undefined) continue;
    if (
      typeof radius !== "number" || !Number.isInteger(radius) || radius < 0 ||
      radius > MAX_STREAMING_RING_RADIUS
    ) {
      push(`${path}.${key}`, `${key} must be an integer 0..${MAX_STREAMING_RING_RADIUS}`);
      ok = false;
    }
  }
  if (!ok) return;
  const rings = fillRings(value);
  if (!(rings.simulate <= rings.render && rings.render <= rings.lowDetail)) {
    push(path, "rings must satisfy simulate ≤ render ≤ lowDetail");
  }
}

/** `bounds`: absent, null, or four integer Chunk coordinates with min ≤ max; returns them when valid. */
function checkBounds(
  value: unknown,
  path: string,
  push: (at: string, m: string) => void,
): ChunkBounds | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) {
    push(path, "bounds must be { minX, minZ, maxX, maxZ } or null");
    return null;
  }
  for (const key of Object.keys(value)) {
    if (!(BOUNDS_KEYS as readonly string[]).includes(key)) {
      push(`${path}.${key}`, `unknown key "${key}"`);
    }
  }
  let ok = true;
  for (const key of BOUNDS_KEYS) {
    const coordinate = value[key];
    if (typeof coordinate !== "number" || !Number.isInteger(coordinate)) {
      push(`${path}.${key}`, `${key} must be an integer Chunk coordinate`);
      ok = false;
    }
  }
  if (!ok) return null;
  const bounds = value as unknown as ChunkBounds;
  if (bounds.minX > bounds.maxX || bounds.minZ > bounds.maxZ) {
    push(path, "bounds min must not exceed max on either axis");
    return null;
  }
  return bounds;
}

/** Rings with every missing radius taken from the defaults. */
function fillRings(value: Readonly<Record<string, unknown>> | undefined): StreamingRingRadii {
  return {
    simulate: (value?.simulate as number | undefined) ?? DEFAULT_STREAMING_RINGS.simulate,
    render: (value?.render as number | undefined) ?? DEFAULT_STREAMING_RINGS.render,
    lowDetail: (value?.lowDetail as number | undefined) ?? DEFAULT_STREAMING_RINGS.lowDetail,
  };
}

/**
 * The Level's Open World setting with defaults filled, or null when the Level is not an Open World.
 * Throws TAE7503 (`worldErrors.invalidOpenWorldSetting`, all problems at once) for invalid radii,
 * bounds, a non-finite sea level, a home Chunk outside the bounds or a Level without settings.recipe.
 */
export function readOpenWorldSetting(level: LevelDocument): OpenWorldSetting | null {
  const body = level as unknown as Readonly<Record<string, unknown>>;
  const problems: ValidationProblem[] = [];
  checkOpenWorldSetting(body, problems);
  if (problems.length > 0) {
    throw worldErrors.invalidOpenWorldSetting({
      level: level.id,
      problems: problems.map((problem) =>
        `${problem.path}: ${problem.message.replace(/^TAE7503: /, "")}`
      ),
    });
  }
  const value = level.settings?.openWorld;
  if (value === undefined || value === null) return null;
  const raw = value as unknown as Readonly<Record<string, unknown>>;
  const rings = isRecord(raw.rings) ? fillRings(raw.rings) : { ...DEFAULT_STREAMING_RINGS };
  const bounds = isRecord(raw.bounds) ? { ...(raw.bounds as unknown as ChunkBounds) } : null;
  const seaLevel = typeof raw.seaLevel === "number" ? raw.seaLevel : null;
  return Object.freeze({ rings: Object.freeze(rings), bounds, seaLevel });
}
