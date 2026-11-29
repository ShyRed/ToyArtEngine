/**
 * Chunk Keys (WLD-08, WLD-12, M04 §8, ADR 0048): the integer grid coordinate of a 64 m Chunk, one
 * packed safe integer per key (shared with C# `ChunkKey.Id`), text form "x,z".
 *
 * @module
 */

import { worldErrors } from "../world_errors.ts";
import type { LevelDocument } from "../level/level_document.ts";

/** Chunk edge length, m (ADR 0016). */
export const CHUNK_SIZE_M = 64;
/** |x| and |z| of every valid Chunk Key are below this (2^25; ±2.1e9 m). */
export const CHUNK_KEY_LIMIT = 33_554_432;
/** 2^26: the multiplier of the packed id. */
const PACK = 67_108_864;

/** The integer grid coordinate of a Chunk. */
export interface ChunkKey {
  readonly x: number;
  readonly z: number;
}
/** Writable form for allocation-free `out` parameters. */
export interface MutableChunkKey {
  x: number;
  z: number;
}

/** True when `n` is an integer inside the Chunk Key range. */
function inRange(n: number): boolean {
  return Number.isInteger(n) && n > -CHUNK_KEY_LIMIT && n < CHUNK_KEY_LIMIT;
}

/** floor(v / 64) with -0 -> 0; TAE7501 for non-finite or out-of-range values. */
function chunkCoordinate(value: number): number {
  if (!Number.isFinite(value)) throw worldErrors.chunkKeyOutOfRange({ value: String(value) });
  const coordinate = Math.floor(value / CHUNK_SIZE_M) + 0; // + 0 turns -0 into 0
  if (!inRange(coordinate)) throw worldErrors.chunkKeyOutOfRange({ value: `${value} m` });
  return coordinate;
}

/** Chunk containing a World Position: (floor(x / 64), floor(z / 64)), -0 -> 0. TAE7501 for non-finite or out-of-range positions. */
export function chunkKeyOf(
  position: Readonly<{ x: number; z: number }>,
  out?: MutableChunkKey,
): ChunkKey {
  const x = chunkCoordinate(position.x);
  const z = chunkCoordinate(position.z);
  if (out === undefined) return { x, z };
  out.x = x;
  out.z = z;
  return out;
}

/** One safe integer per Chunk Key: (x + 2^25) * 2^26 + (z + 2^25). Map keys, Sets, sorting. */
export function chunkKeyId(key: ChunkKey): number {
  if (!inRange(key.x) || !inRange(key.z)) {
    throw worldErrors.chunkKeyOutOfRange({ value: `Chunk Key (${key.x}, ${key.z})` });
  }
  return (key.x + CHUNK_KEY_LIMIT) * PACK + (key.z + CHUNK_KEY_LIMIT);
}

/** The Chunk Key of a packed id (TAE7501 when not a valid id). */
export function chunkKeyFromId(id: number, out?: MutableChunkKey): ChunkKey {
  if (!Number.isSafeInteger(id) || id < 0) {
    throw worldErrors.chunkKeyOutOfRange({ value: `Chunk Key id ${id}` });
  }
  const x = Math.floor(id / PACK) - CHUNK_KEY_LIMIT;
  const z = (id % PACK) - CHUNK_KEY_LIMIT;
  if (!inRange(x) || !inRange(z)) {
    throw worldErrors.chunkKeyOutOfRange({ value: `Chunk Key id ${id}` });
  }
  if (out === undefined) return { x, z };
  out.x = x;
  out.z = z;
  return out;
}

/** "x,z" ("-3,12"); parseChunkKey is its inverse (TAE7502 with the text). */
export function chunkKeyToString(key: ChunkKey): string {
  return `${key.x},${key.z}`;
}

/** The Chunk Key of its text form "x,z" (TAE7502 for anything else, TAE7501 out of range). */
export function parseChunkKey(text: string): ChunkKey {
  const match = /^(-?(?:0|[1-9][0-9]*)),(-?(?:0|[1-9][0-9]*))$/.exec(String(text));
  if (match === null) throw worldErrors.invalidChunkKeyText({ text: String(text) });
  const key = { x: Number(match[1]) + 0, z: Number(match[2]) + 0 };
  if (!inRange(key.x) || !inRange(key.z)) {
    throw worldErrors.chunkKeyOutOfRange({ value: `Chunk Key "${text}"` });
  }
  return key;
}

/** Minimum corner (x * 64, z * 64). */
export function chunkOrigin(
  key: ChunkKey,
  out: { x: number; z: number } = { x: 0, z: 0 },
): { x: number; z: number } {
  out.x = key.x * CHUNK_SIZE_M;
  out.z = key.z * CHUNK_SIZE_M;
  return out;
}

/** Center ((x + 0.5) * 64, (z + 0.5) * 64). */
export function chunkCenter(
  key: ChunkKey,
  out: { x: number; z: number } = { x: 0, z: 0 },
): { x: number; z: number } {
  out.x = (key.x + 0.5) * CHUNK_SIZE_M;
  out.z = (key.z + 0.5) * CHUNK_SIZE_M;
  return out;
}

/** True when chunkKeyOf(position) equals key. */
export function chunkContains(
  key: ChunkKey,
  position: Readonly<{ x: number; z: number }>,
): boolean {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.z)) return false;
  return Math.floor(position.x / CHUNK_SIZE_M) === key.x &&
    Math.floor(position.z / CHUNK_SIZE_M) === key.z;
}

/** True when both keys name the same Chunk. */
export function chunkKeysEqual(a: ChunkKey, b: ChunkKey): boolean {
  return a.x === b.x && a.z === b.z;
}

/** The Chunk Key of a Level: document.chunk or (0, 0). */
export function levelChunkKey(level: Pick<LevelDocument, "chunk">): ChunkKey {
  return level.chunk === undefined ? { x: 0, z: 0 } : { x: level.chunk.x, z: level.chunk.z };
}
