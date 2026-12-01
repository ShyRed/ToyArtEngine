/**
 * Remote Copies (M09 contract §10.3): building them (the reported Prefab, else a clone of the
 * local Player Character, else a bare `transform` with TAE8110), stripping local-only Components
 * and swapping the character controller for a kinematic capsule, and keeping them in step with
 * the current Level (materialize, remove, re-materialize after a foreign despawn).
 *
 * Physics is never imported: its Components are reached by name, with plain data.
 *
 * @module
 */

import type { ComponentName, Entity, EntityId, SpawnData, World } from "@toyart/core";
import { spawnPrefab } from "@toyart/world";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import { writeComponentData } from "./component_blobs.ts";
import { bindRemote, unbindRemote } from "./networked_entities.ts";
import { bindOwned } from "./ownership_changes.ts";
import type { RemoteRecord, ReplicationState } from "./replication_state.ts";
import type { RemoteSpawn } from "./replication_types.ts";

/** Components never copied into a clone of the local Player Character. */
const CLONE_SKIP: ReadonlySet<string> = new Set([
  "uid",
  "name",
  "parent",
  "prefabInstance",
  "netEntity",
  "netRemote",
]);

/** An Entity's Components by name (untyped: physics names are not known to this package). */
type ComponentBag = Record<string, unknown>;

/**
 * Brings every remote record in line with the current Level: materializes copies of this Level
 * (again, when something else despawned them), removes copies of other Levels, and adds the
 * markers to custom copies that became live.
 */
export function reconcileRemoteCopies(world: World, state: ReplicationState): void {
  if (state.ownedOthers.length > 0) rebindOwned(world, state);
  if (state.remotes.size === 0) return;
  const level = state.options.currentLevel(world);
  for (const record of state.remotes.values()) {
    const shown = record.level === level;
    if (record.stableId !== "") {
      reconcileBound(world, state, record, shown);
      continue;
    }
    if (record.entity !== null) {
      const entity = world.get(record.entity);
      if (!shown) {
        removeRemoteCopy(world, state, record);
        continue;
      }
      if (entity === undefined) {
        // Despawned by something else (a Level reload): build it again from the last state.
        state.remotesByEntity.delete(record.entity);
        record.entity = null;
      } else if (record.markersPending) {
        record.markersPending = false;
        addMarkers(world, entity, record);
        writeReplicatedData(world, state, record, entity.id);
      }
    }
    if (shown && record.entity === null) materializeRemoteCopy(world, state, record);
  }
}

/**
 * A record of a networked Entity (M10 §12.3) is bound, never materialized: it binds the Entity
 * with its Stable ID in the current Level, again after a Level reload despawned it, and lets go of
 * it when the record's Level is not the current one.
 */
function reconcileBound(
  world: World,
  state: ReplicationState,
  record: RemoteRecord,
  shown: boolean,
): void {
  if (record.entity !== null && world.get(record.entity) === undefined) {
    state.remotesByEntity.delete(record.entity);
    record.entity = null;
  }
  if (!shown) {
    unbindRemote(world, state, record);
    return;
  }
  if (record.entity === null) bindRemote(world, state, record);
}

/** Owned networked Entities whose Entity is gone (a Level reload) bind the new one. */
function rebindOwned(world: World, state: ReplicationState): void {
  const others = state.ownedOthers;
  for (let i = 0; i < others.length; i++) {
    const record = others[i];
    if (record.entity !== null && world.get(record.entity) !== undefined) continue;
    if (record.entity !== null) state.setOwnedEntity(record, null);
    bindOwned(world, state, record);
  }
}

/** Despawns the copy of `record` (if any) and forgets it; the record stays as data. */
export function removeRemoteCopy(
  world: World,
  state: ReplicationState,
  record: RemoteRecord,
): void {
  if (record.entity === null) return;
  const entity = world.get(record.entity);
  if (entity !== undefined) world.despawn(entity);
  state.remotesByEntity.delete(record.entity);
  record.entity = null;
}

/** Builds the copy of `record` with its last known pose and Component data. */
export function materializeRemoteCopy(
  world: World,
  state: ReplicationState,
  record: RemoteRecord,
): void {
  const spawn: RemoteSpawn = {
    netId: record.netId,
    ownerPlayerId: record.owner,
    prefab: record.prefab,
    level: record.level,
    position: { ...record.position },
    rotation: { ...record.rotation },
  };
  const custom = state.options.spawnRemote;
  // A spawn inside a phase is pending until the flush, so default copies carry the replicated
  // data in their spawn data; custom copies get it with the markers once they are live.
  const id = custom === null
    ? defaultSpawnRemote(world, state, spawn, replicatedData(record))
    : custom(world, spawn);
  record.entity = id;
  record.custom = custom !== null;
  record.markersPending = custom !== null;
  state.remotesByEntity.set(id, record);
}

/** The last received data of every replicated Component, in runtime form. */
function replicatedData(record: RemoteRecord): ComponentBag {
  const data: ComponentBag = {};
  for (const [name, value] of record.components) data[name] = value;
  return data;
}

/** Writes the last received data onto a live copy. */
function writeReplicatedData(
  world: World,
  state: ReplicationState,
  record: RemoteRecord,
  id: EntityId,
): void {
  for (const component of state.replicated) {
    const data = record.components.get(component.name);
    if (data !== undefined) writeComponentData(world, id, component, data);
  }
}

/**
 * Query hook on `netRemote`: strips the default copies (not custom ones) when they become live.
 * Removes `DEFAULT_REMOTE_STRIP` + `remoteStrip`; a removed `characterController` becomes a
 * `rigidBody { kind: "kinematicPosition" }` and a capsule `collider` of its height, radius and
 * layer.
 */
export function stripRemoteCopy(world: World, state: ReplicationState, entity: Entity): void {
  const record = state.remotesByEntity.get(entity.id);
  if (record === undefined || record.custom || record.stableId !== "") return;
  const bag = entity as unknown as ComponentBag;
  const controller = bag.characterController as
    | { readonly height?: number; readonly radius?: number; readonly layer?: string }
    | undefined;
  for (const name of state.options.strip) {
    if (bag[name] !== undefined) world.remove(entity, name as ComponentName);
  }
  if (controller === undefined || !state.options.strip.includes("characterController")) return;
  if (world.registry.component("rigidBody") !== undefined) {
    world.add(entity, "rigidBody" as ComponentName, { kind: "kinematicPosition" } as never);
  }
  if (world.registry.component("collider") !== undefined) {
    const shape: Record<string, unknown> = { kind: "capsule" };
    if (controller.height !== undefined) shape.height = controller.height;
    if (controller.radius !== undefined) shape.radius = controller.radius;
    const collider: Record<string, unknown> = { shape };
    if (controller.layer !== undefined) collider.layer = controller.layer;
    world.add(entity, "collider" as ComponentName, collider as never);
  }
}

/** §10.3 default: the reported Prefab, else a clone of the local Player Character, else a bare transform. */
function defaultSpawnRemote(
  world: World,
  state: ReplicationState,
  spawn: RemoteSpawn,
  replicated: ComponentBag,
): EntityId {
  const markers = {
    ...replicated,
    netEntity: { netId: spawn.netId, owner: spawn.ownerPlayerId, prefab: spawn.prefab },
    netRemote: {},
  };
  if (spawn.prefab !== "" && state.hasPrefabs && world.resource("prefabs").has(spawn.prefab)) {
    return spawnPrefab(world, spawn.prefab, {
      at: spawn.position,
      rotation: spawn.rotation,
      patch: markers as SpawnData,
    });
  }
  const playerId = state.options.findPlayerCharacter(world);
  const player = playerId === null ? undefined : world.get(playerId);
  if (player !== undefined) {
    const data: ComponentBag = {};
    const source = player as unknown as ComponentBag;
    for (const name of Object.keys(source)) {
      if (name === "id" || CLONE_SKIP.has(name) || source[name] === undefined) continue;
      data[name] = source[name];
    }
    const scale = (source.transform as { scale?: unknown } | undefined)?.scale;
    data.transform = scale === undefined
      ? { position: spawn.position, rotation: spawn.rotation }
      : { position: spawn.position, rotation: spawn.rotation, scale };
    Object.assign(data, markers);
    return world.spawn(data as SpawnData).id;
  }
  if (!state.warnedNoAppearance) {
    state.warnedNoAppearance = true;
    state.log.warn(realtimeErrors.noRemoteAppearance({ netId: spawn.netId }));
  }
  return world.spawn(
    {
      transform: { position: spawn.position, rotation: spawn.rotation },
      ...markers,
    } as SpawnData,
  ).id;
}

/** Adds `netEntity`/`netRemote` to a custom copy (it is live: called from the next Tick). */
function addMarkers(world: World, entity: Entity, record: RemoteRecord): void {
  const netEntity = world.ensure(entity, "netEntity");
  netEntity.netId = record.netId;
  netEntity.owner = record.owner;
  netEntity.prefab = record.prefab;
  world.ensure(entity, "netRemote");
}
