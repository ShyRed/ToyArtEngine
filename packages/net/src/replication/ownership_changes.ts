/**
 * Ownership moving to and from this client (M10 contract §6, §12.3, NET-09, NET-25).
 *
 * **Ownership arrives** (`OwnershipChanged` naming one of this connection's Players, M20 §11.5,
 * or a Snapshot spawn owned by one): `netRemote` goes and the body kind comes back, the Entity is teleported to the server's last
 * accepted state with its velocity and blobs, and an owned record sends it from then on, the first
 * update with the teleport hint. When the Entity is not bound yet the state waits in the record.
 *
 * **Ownership leaves** (`EntityUpdate.owner` naming another Player, `revoked`, a granted release):
 * the Entity becomes remote (kinematic) at its current pose and interpolation drives it from the
 * new Owner's updates.
 *
 * @module
 */

import type { Entity, World } from "@toyart/core";
import type { EntityState, OwnershipChanged } from "../generated/protocol.g.ts";
import { decodeComponentBlob, writeComponentData } from "./component_blobs.ts";
import { isConnectionPlayer } from "./local_player_characters.ts";
import {
  bodyOf,
  entityByStableId,
  makeLocal,
  makeRemote,
  markNetEntity,
} from "./networked_entities.ts";
import { dequantizePosition, dequantizeRotation, dequantizeVelocity } from "./quantize.ts";
import type { OwnedRecord, RemoteRecord, ReplicationState } from "./replication_state.ts";

/** Applies an `OwnershipChanged` (queued; `net.receive`). */
export function applyOwnershipChanged(
  world: World,
  state: ReplicationState,
  changed: OwnershipChanged,
): void {
  const client = state.options.client;
  if (client.room === null || client.localPlayers.isCharacterNetId(changed.netId)) return;
  const owned = state.owned.get(changed.netId);
  if (isConnectionPlayer(client, changed.ownerPlayerId)) {
    if (owned !== undefined) {
      // Granted again (idempotent), or moved between this connection's Players (M20 §11.5).
      setOwnedOwner(world, owned, changed.ownerPlayerId);
      return;
    }
    const remote = state.remotes.get(changed.netId);
    if (remote === undefined) {
      // The grant came before the Snapshot spawn that names the Stable ID.
      state.pendingOwnership.set(changed.netId, changed);
      return;
    }
    takeOwnership(world, state, remote, changed.state, changed.ownerPlayerId);
    return;
  }
  state.pendingOwnership.delete(changed.netId);
  if (owned !== undefined) {
    loseOwnership(world, state, owned, changed.ownerPlayerId);
    return;
  }
  const remote = state.remotes.get(changed.netId);
  if (remote !== undefined) setRemoteOwner(world, remote, changed.ownerPlayerId);
}

/**
 * This client owns the Entity of a remote record from now on: the record becomes an owned one
 * (bound to the same Entity, or waiting for it) and the server's `entityState` is applied.
 */
export function takeOwnership(
  world: World,
  state: ReplicationState,
  remote: RemoteRecord,
  entityState: EntityState | null,
  ownerPlayerId: number,
): void {
  state.remotes.delete(remote.netId);
  if (remote.entity !== null) state.remotesByEntity.delete(remote.entity);
  state.pendingOwnership.delete(remote.netId);
  const record = state.createOwned(remote.netId, null, remote.stableId, ownerPlayerId);
  record.pendingState = entityState;
  state.addOwned(record, false);
  const entity = remote.entity === null ? undefined : world.get(remote.entity);
  if (entity !== undefined) adoptOwned(world, state, record, entity, remote.prefab);
  else bindOwned(world, state, record, remote.prefab);
}

/**
 * Binds an owned record that has no live Entity to the Entity with its Stable ID (after a Level
 * reload, or when ownership came first); false when there is none yet.
 */
export function bindOwned(
  world: World,
  state: ReplicationState,
  record: OwnedRecord,
  prefab = "",
): boolean {
  if (record.stableId === "") return false;
  const entity = entityByStableId(world, record.stableId);
  if (entity === undefined || state.remotesByEntity.has(entity.id)) return false;
  adoptOwned(world, state, record, entity, prefab === "" ? entity.netEntity?.prefab ?? "" : prefab);
  return true;
}

/** Makes `entity` the owned record's Entity: local again, marked, and set to the pending state. */
function adoptOwned(
  world: World,
  state: ReplicationState,
  record: OwnedRecord,
  entity: Entity,
  prefab: string,
): void {
  state.setOwnedEntity(record, entity.id);
  makeLocal(world, state, entity);
  markNetEntity(world, entity, record.netId, record.ownerPlayerId, prefab);
  const entityState = record.pendingState;
  record.pendingState = null;
  record.teleportNext = true;
  if (entityState !== null) applyEntityState(world, state, record, entity, entityState);
  wakeIfMoving(entity);
}

/**
 * The kind change rebuilds the physics body, and a body built with `startAsleep` starts asleep:
 * a moving Entity (a throw reaching its next Owner) clears it so the rebuilt body keeps moving.
 */
function wakeIfMoving(entity: Entity): void {
  const body = bodyOf(entity);
  if (body === undefined || body.kind !== "dynamic" || body.startAsleep !== true) return;
  const velocity = body.velocity;
  if (velocity === undefined) return;
  if (velocity.x !== 0 || velocity.y !== 0 || velocity.z !== 0) body.startAsleep = false;
}

/** Teleports the Entity to the server's state, sets the body velocity and writes the blobs. */
function applyEntityState(
  world: World,
  state: ReplicationState,
  record: OwnedRecord,
  entity: Entity,
  entityState: EntityState,
): void {
  const welcome = state.options.client.welcome;
  if (welcome === null) return;
  const position = dequantizePosition(entityState.transform, welcome.chunkSizeMeters, {
    x: 0,
    y: 0,
    z: 0,
  });
  const rotation = dequantizeRotation(entityState.transform.rotation, { x: 0, y: 0, z: 0, w: 1 });
  state.options.applyCorrection(world, entity.id, position, rotation);
  const body = bodyOf(entity);
  if (body !== undefined && body.kind === "dynamic" && body.velocity !== undefined) {
    dequantizeVelocity(entityState.velocity, body.velocity);
  }
  const table = state.options.client.components;
  for (const blob of entityState.components) {
    const name = table.nameOf(blob.componentId);
    const component = state.replicated.find((candidate) => candidate.name === name);
    if (component === undefined) continue;
    const data = decodeComponentBlob(world, component, blob.data);
    if (typeof data === "string") {
      state.log.warn(
        `Ownership state "${component.name}" of net id ${record.netId} ignored: ${data}`,
      );
      continue;
    }
    writeComponentData(world, entity.id, component, data);
  }
  record.hasLastPosition = true;
  record.lastPosition.x = position.x;
  record.lastPosition.y = position.y;
  record.lastPosition.z = position.z;
}

/**
 * Another Player (or the server) owns the Entity from now on: the owned record goes, the Entity
 * becomes remote (kinematic) and a remote record holds it at its current pose until updates come.
 */
export function loseOwnership(
  world: World,
  state: ReplicationState,
  owned: OwnedRecord,
  newOwner: number,
): RemoteRecord {
  state.removeOwned(owned.netId);
  if (state.correction !== null && state.correction.entity === owned.entity) {
    state.correction = null;
  }
  const remote = state.createRemote(owned.netId, owned.stableId);
  remote.owner = newOwner;
  remote.level = state.options.currentLevel(world);
  const entity = owned.entity === null ? undefined : world.get(owned.entity);
  if (entity === undefined) return remote;
  remote.prefab = entity.netEntity?.prefab ?? "";
  const transform = entity.transform;
  if (transform !== undefined) {
    remote.position.x = transform.position.x;
    remote.position.y = transform.position.y;
    remote.position.z = transform.position.z;
    remote.rotation.x = transform.rotation.x;
    remote.rotation.y = transform.rotation.y;
    remote.rotation.z = transform.rotation.z;
    remote.rotation.w = transform.rotation.w;
    const time = world.resource("netTime");
    remote.buffer.push(time.renderTimeMs, remote.position, remote.rotation, remote.velocity);
  }
  remote.entity = entity.id;
  state.remotesByEntity.set(entity.id, remote);
  markNetEntity(world, entity, remote.netId, newOwner, remote.prefab);
  makeRemote(world, state, entity);
  return remote;
}

/**
 * Gives up every owned record whose Owner is no longer one of this connection's Players (a guest
 * seat was removed, M20 §11.5): the server released those Entities with the seat, so each becomes
 * a remote copy held at its current pose until a Snapshot or `OwnershipChanged` names the new
 * Owner (a Level Entity) or despawns it. Nothing is sent for that Player id again (TAE8905).
 */
export function releaseVanishedOwners(world: World, state: ReplicationState): void {
  const client = state.options.client;
  if (client.room === null || state.ownedOthers.length === 0) return;
  for (const record of [...state.ownedOthers]) {
    if (!isConnectionPlayer(client, record.ownerPlayerId)) loseOwnership(world, state, record, 0);
  }
}

/** An owned record moved to another of this connection's Players: its updates go with that Player's. */
function setOwnedOwner(world: World, owned: OwnedRecord, ownerPlayerId: number): void {
  owned.ownerPlayerId = ownerPlayerId;
  const entity = owned.entity === null ? undefined : world.get(owned.entity);
  const netEntity = entity?.netEntity;
  if (netEntity !== undefined) netEntity.owner = ownerPlayerId;
}

/** A remote record's Owner changed (between other Players or the server). */
export function setRemoteOwner(world: World, remote: RemoteRecord, owner: number): void {
  remote.owner = owner;
  const entity = remote.entity === null ? undefined : world.get(remote.entity);
  const netEntity = entity?.netEntity;
  if (netEntity !== undefined) netEntity.owner = owner;
}
