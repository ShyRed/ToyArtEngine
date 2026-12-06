/**
 * The seam between decoded Critical Data and the kit's Nav Map (M16 contract §10.3, §18.5): the
 * `walkable@1` output of one Chunk. `game.critical` decodes it like the other outputs; until the
 * decoder names it, the output arrives as a Game payload with tag 203 (`WalkableData`), so both
 * shapes are read here and nowhere else.
 *
 * Internal to the kit.
 *
 * @module
 */

import type { CriticalChunk } from "@toyart/core";
import { WalkableDataDescriptor } from "@toyart/net";

/** The Walkable Data of one Chunk (the generated `WalkableData` payload). */
export interface WalkableOutput {
  readonly cellSizeMm: number;
  readonly width: number;
  readonly depth: number;
  readonly cells: Uint8Array;
}

/** The Critical Data tag of `WalkableData` (203). */
export const WALKABLE_DATA_TAG: number = WalkableDataDescriptor.tag;

/** True when `data` has the shape of a {@link WalkableOutput}. */
function isWalkableData(data: unknown): data is WalkableOutput {
  if (typeof data !== "object" || data === null) return false;
  const value = data as Record<string, unknown>;
  return typeof value.cellSizeMm === "number" && typeof value.width === "number" &&
    typeof value.depth === "number" && value.cells instanceof Uint8Array;
}

/** The first walkable output of a Chunk's Critical Data, or undefined when it has none. */
export function walkableOutputOf(chunk: CriticalChunk): WalkableOutput | undefined {
  for (const step of chunk.outputs) {
    const output = step.output as { readonly kind: string; readonly tag?: number; data?: unknown };
    const named = output.kind === "walkable";
    const tagged = output.kind === "game" && output.tag === WALKABLE_DATA_TAG;
    if ((named || tagged) && isWalkableData(output.data)) return output.data;
  }
  return undefined;
}
