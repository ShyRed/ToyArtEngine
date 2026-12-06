/**
 * The decoded Walkable Data of a Chunk (`walkable@1`, Critical Data tag 203, M16 contract §10.1,
 * §18.5) as `game.critical.walkable()` hands it out: the cell size, the grid's size and its cells,
 * plus the Chunk, ready for `walkableGridFromCritical(data, data.chunk)` of `@toyart/world`.
 *
 * The output is read from either shape `@toyart/net` may decode it into: a built-in output of kind
 * `walkable`, or a `game` output of tag 203 (when the descriptor was registered with
 * `registerCriticalData`). Results are cached per decoded Chunk, so the same Critical Data gives
 * the same object and readers can compare by reference.
 *
 * Internal module.
 *
 * @module
 */

import type { CriticalChunk } from "@toyart/core";

/** The Critical Data tag of `WalkableData` (protocol v6, `WalkableDataDescriptor.tag`). */
export const WALKABLE_DATA_TAG = 203;

/** One Chunk's Walkable Data: `width × depth` cells, row-major (x fastest); 0 blocked, ≥ 1 walkable. */
export interface CriticalWalkable {
  /** The Chunk the grid covers; its −x/−z corner is the grid's origin. */
  readonly chunk: { readonly x: number; readonly z: number };
  /** The step id of the walkable output. */
  readonly stepId: string;
  /** Cell edge in millimetres (250–2000). */
  readonly cellSizeMm: number;
  /** Cells along x. */
  readonly width: number;
  /** Cells along z. */
  readonly depth: number;
  /** `width × depth` cell values; 0 blocked, 1 walkable, 2–255 reserved for costs. */
  readonly cells: Uint8Array;
}

/** What a decoded output looks like before its kind is known. */
interface LooseOutput {
  readonly kind: string;
  readonly tag?: number;
  readonly data?: unknown;
}

/** What a `WalkableData` payload holds. */
interface WalkablePayload {
  readonly cellSizeMm: number;
  readonly width: number;
  readonly depth: number;
  readonly cells: Uint8Array;
}

const NONE = Symbol("no walkable output");
const cache = new WeakMap<CriticalChunk, CriticalWalkable | typeof NONE>();

/**
 * The first walkable output of a Chunk's Critical Data (Recipe order), or undefined when it has
 * none or its payload is not a complete grid.
 */
export function walkableOf(data: CriticalChunk): CriticalWalkable | undefined {
  let found = cache.get(data);
  if (found === undefined) {
    found = findWalkable(data) ?? NONE;
    cache.set(data, found);
  }
  return found === NONE ? undefined : found;
}

function findWalkable(data: CriticalChunk): CriticalWalkable | undefined {
  for (const step of data.outputs) {
    const output = step.output as LooseOutput;
    const isWalkable = output.kind === "walkable" ||
      (output.kind === "game" && output.tag === WALKABLE_DATA_TAG);
    if (!isWalkable || !isWalkablePayload(output.data)) continue;
    return Object.freeze({
      chunk: Object.freeze({ x: data.chunk.x, z: data.chunk.z }),
      stepId: step.stepId,
      cellSizeMm: output.data.cellSizeMm,
      width: output.data.width,
      depth: output.data.depth,
      cells: output.data.cells,
    });
  }
  return undefined;
}

function isWalkablePayload(value: unknown): value is WalkablePayload {
  if (typeof value !== "object" || value === null) return false;
  const payload = value as Partial<WalkablePayload>;
  return isPositiveInteger(payload.cellSizeMm) && isPositiveInteger(payload.width) &&
    isPositiveInteger(payload.depth) && payload.cells instanceof Uint8Array &&
    payload.cells.length === payload.width * payload.depth;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}
