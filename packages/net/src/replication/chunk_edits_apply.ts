/**
 * Sequence checks of Open World Edit Layer ops on the client (M13 §7.2, ADR 0089), used by
 * `edit_ops_apply.ts` in `net.receive`: which ops of a `ChunkEdits` reply or a live `EditOps`
 * message apply, in order, to the client's {@link EditLayerStore}.
 *
 * - Ops of a Chunk apply strictly in seq order: an op at or below the Chunk's `lastSeq` is a
 *   duplicate (skipped); an op above `max(lastSeq, compactedThrough) + 1` is a gap: TAE8122, the op
 *   and the Chunk's later ops of the message are dropped and the Chunk is requested again ("full",
 *   "now", with its known seq). Ops at or below `compactedThrough` come from a compacted layer and
 *   may skip numbers.
 * - `ChunkEdits{reset}` clears the Chunk's layer first; a non-reset reply whose `fromSeq` is above
 *   the Chunk's `lastSeq` is a gap as a whole. After the reply the layer's `lastSeq` is the reply's
 *   (unless more parts of a split reply follow).
 * - Live ops of a Chunk without a layer (no `ChunkEdits` received yet) are skipped: the reply that
 *   subscribes the Chunk carries them.
 *
 * Internal module.
 *
 * @module
 */

import { type ChunkKey, chunkKeyToString } from "@toyart/world";
import type { ChunkEdits, EditOp } from "../generated/protocol.g.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import type { ReplicationState } from "./replication_state.ts";

/** Ops per `ChunkEdits` message (protocol limit); a full message may have more parts. */
export const MAX_OPS_PER_CHUNK_EDITS = 4096;

/** True for a `ChunkEdits` reply (as opposed to an `EditOps` message). */
export function isChunkEdits(message: { readonly worldId: string }): message is ChunkEdits {
  return "fromSeq" in message;
}

/** The ops of a `ChunkEdits` reply that apply (already applied to the layer store), or null. */
export function acceptChunkEdits(state: ReplicationState, message: ChunkEdits): EditOp[] | null {
  const layers = state.options.client.chunks.editLayers;
  const key = { x: message.chunkX, z: message.chunkZ };
  if (message.reset) layers.reset(key, message.compactedThrough);
  else {
    const last = layers.get(key)?.lastSeq ?? 0;
    if (message.fromSeq > last) {
      reportGap(state, key, last, message.fromSeq + 1);
      return null;
    }
    layers.markSynced(key, 0, message.compactedThrough);
  }
  const gaps = new Set<string>();
  const accepted = acceptOps(state, message.ops, message.compactedThrough, false, gaps);
  const lastOp = message.ops.at(-1);
  const morePartsFollow = message.ops.length >= MAX_OPS_PER_CHUNK_EDITS &&
    lastOp !== undefined && lastOp.seq < message.lastSeq;
  if (gaps.size === 0 && !morePartsFollow) {
    layers.markSynced(key, message.lastSeq, message.compactedThrough);
  }
  return accepted;
}

/** The ops of a live `EditOps` message in an Open World Room that apply (already applied). */
export function acceptLiveOps(state: ReplicationState, ops: readonly EditOp[]): EditOp[] {
  return acceptOps(state, ops, null, true, new Set());
}

/**
 * Applies ops in order to the layer store and returns them; skips duplicates, drops gaps (and the
 * Chunk's later ops). `compactedThrough` null: each Chunk's own.
 */
function acceptOps(
  state: ReplicationState,
  ops: readonly EditOp[],
  compactedThrough: number | null,
  needsLayer: boolean,
  gaps: Set<string>,
): EditOp[] {
  const layers = state.options.client.chunks.editLayers;
  const accepted: EditOp[] = [];
  for (const op of ops) {
    const key = { x: op.chunkX, z: op.chunkZ };
    const name = chunkKeyToString(key);
    if (gaps.has(name)) continue;
    const layer = layers.get(key);
    if (layer === null && needsLayer) {
      state.log.debug(`edit op ${op.seq} of Chunk ${name} skipped: the Chunk is not subscribed`);
      continue;
    }
    const last = layer?.lastSeq ?? 0;
    if (op.seq <= last) continue; // a duplicate (resubscribe, a reply racing a live op)
    const compacted = compactedThrough ?? layer?.compactedThrough ?? 0;
    if (op.seq > compacted && op.seq !== Math.max(last, compacted) + 1) {
      gaps.add(name);
      reportGap(state, key, last, op.seq);
      continue;
    }
    layers.apply(op);
    accepted.push(op);
  }
  return accepted;
}

/** TAE8122 and a resync request for the Chunk. */
function reportGap(state: ReplicationState, key: ChunkKey, lastSeq: number, seq: number): void {
  state.log.warn(realtimeErrors.editLayerGap({ chunk: chunkKeyToString(key), lastSeq, seq }));
  state.options.client.chunks.resync(key);
}
