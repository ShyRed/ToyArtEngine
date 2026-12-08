/**
 * Impostor atlases in the Generation Cache (REN-39; M21 contract §11.3, §13): the `impostor`
 * namespace holds one entry per species, view size, backend and look (Recipe document, key
 * light, Style Vector), so a warm load uploads the atlas instead of rendering 64 views.
 *
 * An entry is a small header (format, view size, the card's centre offset from its owner and its
 * radius, as float32) followed by the atlas pixels as `readRenderTargetPixelsAsync` returns them.
 * A `DataTexture` of those rows (`flipY` off) samples like the render target it was read from, so
 * the card material (and its per-backend `topDown` row order) is the same for both; the WebGPU
 * case is checked on a real GPU by `impostor_gpu_test.ts`. WebGL2 reads and uploads bottom row
 * first and samples neither flipped.
 *
 * @module
 */

import type { GenerationCache } from "@toyart/procgen";
import { IMPOSTOR_GRID } from "../../impostors/impostor_views.ts";
import type { Any } from "../grass/grass_material.ts";
import { atlasSize } from "./impostor_atlas.ts";

/** Bumped when the atlas pixels or the entry layout change (part of every key). */
export const IMPOSTOR_CACHE_FORMAT = 1;

/** Float32 slots of the entry header. */
const HEADER_FLOATS = 8;
const HEADER_BYTES = HEADER_FLOATS * 4;

/** What decides an atlas's pixels: the parts of its cache key. */
export interface ImpostorCacheKeyParts {
  /** `<recipe>#<seed>`. */
  readonly species: string;
  /** The species' Recipe document (any edit to it changes the key). */
  readonly recipe: unknown;
  readonly viewSize: number;
  readonly backend: "webgpu" | "webgl2";
  /** The key light the views were lit by. */
  readonly light: {
    readonly direction: { readonly x: number; readonly y: number; readonly z: number };
    readonly color: number;
    readonly intensity: number;
    readonly ambient: number;
  };
  /** The Style Vector at bake time (palette and family values the materials read). */
  readonly style: ArrayLike<number>;
}

/** A baked species as stored: the card's centre offset from its owner, radius and pixels. */
export interface ImpostorCacheEntry {
  readonly viewSize: number;
  readonly offset: { readonly x: number; readonly y: number; readonly z: number };
  readonly radius: number;
  /** RGBA8 atlas pixels in read-back row order (`atlasSize(viewSize)`² × 4 bytes). */
  readonly pixels: Uint8Array;
}

/** Rounds to 4 decimals, so float noise in a value never splits one look into two keys. */
function round(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

/** The (unhashed) cache key of an atlas: canonical JSON of its parts. */
export function impostorCacheKey(parts: ImpostorCacheKeyParts): string {
  const { direction, color, intensity, ambient } = parts.light;
  const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
  return JSON.stringify([
    `impostor@${IMPOSTOR_CACHE_FORMAT}`,
    IMPOSTOR_GRID,
    parts.species,
    parts.viewSize,
    parts.backend,
    [direction.x / length, direction.y / length, direction.z / length].map(round),
    color,
    round(intensity),
    round(ambient),
    Array.from(parts.style, round),
    parts.recipe ?? null,
  ]);
}

/** Packs an entry into the bytes the cache stores. */
export function encodeImpostorEntry(entry: ImpostorCacheEntry): Uint8Array {
  const bytes = new Uint8Array(HEADER_BYTES + entry.pixels.byteLength);
  const header = new Float32Array(bytes.buffer, 0, HEADER_FLOATS);
  header.set([
    IMPOSTOR_CACHE_FORMAT,
    entry.viewSize,
    entry.offset.x,
    entry.offset.y,
    entry.offset.z,
    entry.radius,
  ]);
  bytes.set(entry.pixels, HEADER_BYTES);
  return bytes;
}

/** Unpacks stored bytes; null when they are not an entry of `viewSize` (stale or corrupt). */
export function decodeImpostorEntry(
  bytes: Uint8Array,
  viewSize: number,
): ImpostorCacheEntry | null {
  const edge = atlasSize(viewSize);
  if (bytes.byteLength !== HEADER_BYTES + edge * edge * 4) return null;
  const header = new Float32Array(bytes.slice(0, HEADER_BYTES).buffer);
  if (header[0] !== IMPOSTOR_CACHE_FORMAT || header[1] !== viewSize) return null;
  const radius = header[5];
  if (!(radius > 0)) return null;
  return {
    viewSize,
    offset: { x: header[2], y: header[3], z: header[4] },
    radius,
    pixels: bytes.subarray(HEADER_BYTES),
  };
}

/**
 * An atlas texture of uv-ordered `pixels`, filtered like the atlas render target (linear, no
 * mipmaps), so a card samples it as it samples the render target.
 */
export function createAtlasDataTexture(three: Any, pixels: Uint8Array, viewSize: number): Any {
  const edge = atlasSize(viewSize);
  const texture = new three.DataTexture(
    pixels,
    edge,
    edge,
    three.RGBAFormat,
    three.UnsignedByteType,
  );
  texture.minFilter = three.LinearFilter;
  texture.magFilter = three.LinearFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.name = "toyart:impostorAtlas";
  texture.needsUpdate = true;
  return texture;
}

/** Loads and stores baked atlases in the Generation Cache's `impostor` namespace. */
export class ImpostorAtlasStore {
  readonly #cache: Promise<GenerationCache>;

  constructor(cache: Promise<GenerationCache>) {
    this.#cache = cache;
  }

  /** The cached entry of `key` for `viewSize`, or null (a miss, stale or corrupt entry, failure). */
  async load(key: string, viewSize: number): Promise<ImpostorCacheEntry | null> {
    try {
      const bytes = await (await this.#cache).get("impostor", key);
      return bytes === null ? null : decodeImpostorEntry(bytes, viewSize);
    } catch {
      return null; // Best effort (I4): the caller bakes on the GPU.
    }
  }

  /** Stores `entry` under `key` (best effort; failures are counted by the cache). */
  async save(key: string, entry: ImpostorCacheEntry): Promise<void> {
    try {
      await (await this.#cache).put("impostor", key, encodeImpostorEntry(entry));
    } catch {
      // Best effort (I4).
    }
  }
}
