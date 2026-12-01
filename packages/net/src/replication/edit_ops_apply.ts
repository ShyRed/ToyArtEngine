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
 *
 * `terrain` and `kitPiece` are reserved (M12/M13) and skipped with TAE8116.
 *
 * @module
 */

import type { Entity, RegisteredComponent, SpawnData, World } from "@toyart/core";
import { spawnPrefab } from "@toyart/world";
import type { ComponentBlob, EditOp, EditOps } from "../generated/protocol.g.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import { decodeComponentBlob, writeComponentData } from "./component_blobs.ts";
import { entityByStableId } from "./networked_entities.ts";
import { dequantizePosition, dequantizeRotation } from "./quantize.ts";
import type { ReplicationState } from "./replication_state.ts";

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
  for (const editOps of pending) {
    if (editOps.worldId !== room.worldId) {
      state.log.debug(
        `EditOps of Game World "${editOps.worldId}" ignored (the Room's is "${room.worldId}")`,
      );
      continue;
    }
    applyEditOps(world, state, editOps);
  }
  pending.length = 0;
}

/** Applies one EditOps message in order. */
function applyEditOps(world: World, state: ReplicationState, editOps: EditOps): void {
  // A full message replaces the Layer: Entities earlier ops placed go, unless an op of this
  // message places the same Stable ID again (then the Entity stays and takes the op's state).
  const replaced = new Map<string, Entity>();
  if (editOps.full && state.editPlaced !== null) {
    const stableIds = world.resource("stableIds");
    for (const entity of state.editPlaced.entities) {
      const uid = stableIds.uidOf(entity.id);
      if (uid === undefined) world.despawn(entity);
      else replaced.set(uid, entity);
    }
  }
  for (const op of editOps.ops) {
    const problem = applyOp(world, state, op, replaced);
    if (problem !== null) warnOnce(state, editOps.worldId, op, problem);
  }
  for (const entity of replaced.values()) world.despawn(entity);
}

/** Applies one op; returns why it could not be applied, or null. */
function applyOp(
  world: World,
  state: ReplicationState,
  op: EditOp,
  replaced: Map<string, Entity>,
): string | null {
  switch (op.kind) {
    case "place":
      return place(world, state, op, replaced);
    case "remove": {
      const entity = entityByStableId(world, op.stableId);
      if (entity === undefined) return `no Entity has the Stable ID "${op.stableId}"`;
      world.despawn(entity);
      return null;
    }
    case "modify": {
      const entity = entityByStableId(world, op.stableId);
      if (entity === undefined) return `no Entity has the Stable ID "${op.stableId}"`;
      const problem = decodeBlobs(world, state, op.components, (component, data) => {
        writeComponentData(world, entity.id, component, data);
      });
      return problem;
    }
    default:
      return `"${op.kind}" ops are not supported yet`;
  }
}

function place(
  world: World,
  state: ReplicationState,
  op: EditOp,
  replaced: Map<string, Entity>,
): string | null {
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
  if (world.registry.component("editPlaced") !== undefined) patch.editPlaced = {};
  const welcome = state.options.client.welcome;
  const chunkSize = welcome?.chunkSizeMeters ?? 64;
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
    return error instanceof Error ? error.message : String(error);
  }
  return problem;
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
