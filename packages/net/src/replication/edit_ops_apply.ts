/**
 * Edit Layer ops on the client (M10 contract §10.4, §12.3, PROC-27): `EditOps` messages are
 * applied in `net.receive`, in order, once the Room's Level is the current Level and only when
 * their `worldId` is the Room's current Game World.
 *
 * - `place` spawns the Prefab with the op's Stable ID, pose and decoded blobs, marked `editPlaced`
 *   (Prefab not loaded: TAE8116 once per op, skipped).
 * - `remove` despawns the Entity with that Stable ID.
 * - `modify` decodes the blobs and writes the Components.
 * - `full` despawns every Entity earlier ops placed first.
 * - `terrain` and `kitPiece` (M13) change no Entity: they go to the client's Edit Layer store
 *   (`client.chunks.editLayers`), which the engine builds terrain and Kit Pieces from.
 *
 * In an Open World Room (M13 §7.2) the Layer arrives per Chunk: `ChunkEdits` replies and live
 * `EditOps` pass the sequence checks of `chunk_edits_apply.ts` first (gaps: TAE8122 and a
 * resync), and `ChunkEdits{reset}` replaces only that Chunk's placed Entities (by position).
 *
 * Spawns inside a phase stay pending until the phase-end flush, where the `stableIds` index
 * learns them, so places are collected and spawned once every queued message was applied: a
 * `remove` or `modify` of a Stable ID placed earlier in the same `net.receive` drops the place or
 * merges into its patch, and a second place of that Stable ID is skipped. (A full replay of the
 * append-only Edit Layer carries `[place X, ..., remove X]` in one message.)
 *
 * @module
 */

import type { Entity, RegisteredComponent, SpawnData, World } from "@toyart/core";
import { chunkContains, type ChunkKey, spawnPrefab } from "@toyart/world";
import type { ComponentBlob, EditOp } from "../generated/protocol.g.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import { acceptChunkEdits, acceptLiveOps, isChunkEdits } from "./chunk_edits_apply.ts";
import { decodeComponentBlob, writeComponentData } from "./component_blobs.ts";
import { entityByStableId } from "./networked_entities.ts";
import { dequantizePosition, dequantizeRotation } from "./quantize.ts";
import type { ReplicationState } from "./replication_state.ts";

/** A `place` collected in this `net.receive`, spawned after the last message. */
interface PendingPlace {
  readonly op: EditOp;
  /** The Game World of the message (for the TAE8116 key). */
  readonly worldId: string;
  /** Decoded Component data by name: the op's blobs, then those of later `modify` ops. */
  readonly patch: Record<string, unknown>;
  /** Problems decoding the blobs (warned once the place is spawned). */
  problem: string | null;
}

/** What the ops of one `net.receive` changed that the World does not show before the flush. */
interface EditBatch {
  /** Places by Stable ID, in op order. */
  readonly places: Map<string, PendingPlace>;
  /** Stable IDs of live Entities despawned in this call (the despawn is still queued). */
  readonly removed: Set<string>;
}

/**
 * Applies the queued EditOps whose Level is loaded. Messages for another Game World are dropped;
 * messages wait while the current Level is not the Room's (a Level change is loading).
 */
export function applyPendingEditOps(world: World, state: ReplicationState): void {
  const pending = state.pendingEditOps;
  if (pending.length === 0) return;
  const room = state.options.client.room;
  if (room === null) {
    pending.length = 0;
    return;
  }
  if (state.options.currentLevel(world) !== room.info.level) return;
  const batch: EditBatch = { places: new Map(), removed: new Set() };
  const openWorld = state.options.client.chunks.info !== null;
  const layers = state.options.client.chunks.editLayers;
  for (const message of pending) {
    if (message.worldId !== room.worldId) {
      state.log.debug(
        `EditOps of Game World "${message.worldId}" ignored (the Room's is "${room.worldId}")`,
      );
      continue;
    }
    if (isChunkEdits(message)) {
      // M13 §7.2: a Chunk's Edit Layer reply (Open World Rooms only).
      if (!openWorld) continue;
      const ops = acceptChunkEdits(state, message);
      const key = { x: message.chunkX, z: message.chunkZ };
      if (ops !== null) {
        applyEditOps(world, state, message.worldId, ops, batch, message.reset ? key : null);
      }
    } else if (openWorld) {
      applyEditOps(world, state, message.worldId, acceptLiveOps(state, message.ops), batch, null);
    } else {
      // M10: a Room on a Level; terrain and Kit Piece ops still reach the layer store.
      if (message.full) layers.clear();
      for (const op of message.ops) layers.apply(op);
      applyEditOps(world, state, message.worldId, message.ops, batch, message.full ? "all" : null);
    }
  }
  pending.length = 0;
  spawnPlaces(world, state, batch);
}

/**
 * Applies the ops of one message in order. `replace` "all" (M10 `full`) or a Chunk Key (M13
 * `ChunkEdits{reset}`): the ops replace the Layer (of that Chunk): Entities earlier ops placed (in
 * that Chunk) go, unless an op of this message places the same Stable ID again (then the Entity
 * stays and takes the op's state). Places collected from earlier messages of this call are
 * replaced too.
 */
function applyEditOps(
  world: World,
  state: ReplicationState,
  worldId: string,
  ops: readonly EditOp[],
  batch: EditBatch,
  replace: "all" | ChunkKey | null,
): void {
  const replaced = new Map<string, Entity>();
  if (replace !== null) {
    for (const [uid, place] of batch.places) {
      if (replace === "all" || inChunk(place.op, replace)) batch.places.delete(uid);
    }
    if (state.editPlaced !== null) {
      const stableIds = world.resource("stableIds");
      for (const entity of state.editPlaced.entities) {
        const position = entity.transform?.position;
        if (replace !== "all" && (position === undefined || !chunkContains(replace, position))) {
          continue;
        }
        const uid = stableIds.uidOf(entity.id);
        if (uid === undefined) world.despawn(entity);
        else if (!batch.removed.has(uid)) replaced.set(uid, entity);
      }
    }
  }
  for (const op of ops) {
    const problem = applyOp(world, state, worldId, op, replaced, batch);
    if (problem !== null) warnOnce(state, worldId, op, problem);
  }
  for (const [uid, entity] of replaced) despawnLive(world, batch, uid, entity);
}

/** True when the op belongs to the Chunk. */
function inChunk(op: EditOp, key: ChunkKey): boolean {
  return op.chunkX === key.x && op.chunkZ === key.z;
}

/** Applies one op; returns why it could not be applied, or null. */
function applyOp(
  world: World,
  state: ReplicationState,
  worldId: string,
  op: EditOp,
  replaced: Map<string, Entity>,
  batch: EditBatch,
): string | null {
  switch (op.kind) {
    case "place":
      return place(world, state, worldId, op, replaced, batch);
    case "remove": {
      if (batch.places.delete(op.stableId)) return null;
      const entity = liveEntity(world, batch, op.stableId);
      if (entity === undefined) return `no Entity has the Stable ID "${op.stableId}"`;
      replaced.delete(op.stableId);
      despawnLive(world, batch, op.stableId, entity);
      return null;
    }
    case "modify": {
      const pending = batch.places.get(op.stableId);
      if (pending !== undefined) {
        return decodeBlobs(world, state, op.components, (component, data) => {
          pending.patch[component.name] = data;
        });
      }
      const entity = liveEntity(world, batch, op.stableId);
      if (entity === undefined) return `no Entity has the Stable ID "${op.stableId}"`;
      return decodeBlobs(world, state, op.components, (component, data) => {
        writeComponentData(world, entity.id, component, data);
      });
    }
    case "terrain":
    case "kitPiece":
      return null; // applied to the Edit Layer store by the caller
    default:
      return `"${op.kind}" ops are not supported`;
  }
}

/** The live Entity with the Stable ID, unless this call despawned it already. */
function liveEntity(world: World, batch: EditBatch, stableId: string): Entity | undefined {
  return batch.removed.has(stableId) ? undefined : entityByStableId(world, stableId);
}

function despawnLive(world: World, batch: EditBatch, stableId: string, entity: Entity): void {
  batch.removed.add(stableId);
  world.despawn(entity);
}

function place(
  world: World,
  state: ReplicationState,
  worldId: string,
  op: EditOp,
  replaced: Map<string, Entity>,
  batch: EditBatch,
): string | null {
  if (batch.places.has(op.stableId)) return null; // placed earlier in this call
  if (batch.removed.has(op.stableId)) {
    // The old Entity's despawn is still queued: its Stable ID stays taken until the flush.
    return `the Entity with the Stable ID "${op.stableId}" was removed in the same Tick`;
  }
  const existing = entityByStableId(world, op.stableId);
  if (existing !== undefined) {
    if (!replaced.delete(op.stableId)) return null; // already placed
    return placeAgain(world, state, op, existing);
  }
  if (!state.hasPrefabs || !world.resource("prefabs").has(op.prefab)) {
    return `the Prefab "${op.prefab}" is not loaded`;
  }
  const patch: Record<string, unknown> = {};
  const problem = decodeBlobs(world, state, op.components, (component, data) => {
    patch[component.name] = data;
  });
  batch.places.set(op.stableId, { op, worldId, patch, problem });
  return null;
}

/** Spawns the collected places in op order (TAE8116 once for a place that fails). */
function spawnPlaces(world: World, state: ReplicationState, batch: EditBatch): void {
  if (batch.places.size === 0) return;
  const marked = world.registry.component("editPlaced") !== undefined;
  const chunkSize = state.options.client.welcome?.chunkSizeMeters ?? 64;
  for (const pending of batch.places.values()) {
    const { op, patch } = pending;
    if (marked) patch.editPlaced = {};
    let problem = pending.problem;
    try {
      spawnPrefab(world, op.prefab, {
        id: op.stableId,
        ...(op.transform === null ? {} : {
          at: dequantizePosition(op.transform, chunkSize, { x: 0, y: 0, z: 0 }),
          rotation: dequantizeRotation(op.transform.rotation, { x: 0, y: 0, z: 0, w: 1 }),
        }),
        patch: patch as SpawnData,
      });
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    if (problem !== null) warnOnce(state, pending.worldId, op, problem);
  }
}

/** A full message places an Entity that is already there: it takes the op's pose and blobs. */
function placeAgain(
  world: World,
  state: ReplicationState,
  op: EditOp,
  entity: Entity,
): string | null {
  const transform = entity.transform;
  if (op.transform !== null && transform !== undefined) {
    const chunkSize = state.options.client.welcome?.chunkSizeMeters ?? 64;
    dequantizePosition(op.transform, chunkSize, transform.position);
    dequantizeRotation(op.transform.rotation, transform.rotation);
  }
  return decodeBlobs(world, state, op.components, (component, data) => {
    writeComponentData(world, entity.id, component, data);
  });
}

/** Decodes each blob of a registered Component into `use`; returns the problems, or null. */
function decodeBlobs(
  world: World,
  state: ReplicationState,
  blobs: readonly ComponentBlob[],
  use: (component: RegisteredComponent, data: Record<string, unknown>) => void,
): string | null {
  const problems: string[] = [];
  for (const blob of blobs) {
    const name = state.options.client.components.nameOf(blob.componentId);
    const component = name === undefined ? undefined : world.registry.component(name);
    if (component === undefined) {
      problems.push(`unknown Component id ${blob.componentId}`);
      continue;
    }
    const data = decodeComponentBlob(world, component, blob.data);
    if (typeof data === "string") problems.push(`${component.name}: ${data}`);
    else use(component, data);
  }
  return problems.length === 0 ? null : problems.join("; ");
}

function warnOnce(state: ReplicationState, worldId: string, op: EditOp, reason: string): void {
  const key = `${worldId}|${op.chunkX},${op.chunkZ}|${op.seq}`;
  if (state.warnedEditOps.has(key)) return;
  state.warnedEditOps.add(key);
  state.log.warn(realtimeErrors.editOpFailed({ worldId, seq: op.seq, kind: op.kind, reason }));
}
