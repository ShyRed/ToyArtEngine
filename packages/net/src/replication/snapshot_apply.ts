/**
 * Applying a Snapshot to the remote records (M09 contract §9.7, §10.5 `net.receive`; M10 §12.3):
 * spawns create records, updates add interpolation states, Level changes, Component blobs and
 * Owner changes, despawns remove records and their copies. A full Snapshot (join, resume) also
 * drops every record it does not list. The copies themselves are (re)built, and networked Entities
 * bound by Stable ID, by `reconcileRemoteCopies` afterwards.
 *
 * M10: a spawn or update naming this Player as the Owner of a networked Entity hands it over
 * (`ownership_changes.ts`); a despawn of a bound Entity unbinds it instead of despawning it (it
 * left this client's interest and holds still); Entities this client owns ignore their updates
 * except an Owner change, and a despawn drops them (an Edit op or a Level change removed them).
 *
 * @module
 */

import type { World } from "@toyart/core";
import type {
  ComponentBlob,
  EntitySpawn,
  EntityUpdate,
  Snapshot,
} from "../generated/protocol.g.ts";
import { decodeComponentBlob, writeComponentData } from "./component_blobs.ts";
import { isCharacterRecord, isConnectionPlayer } from "./local_player_characters.ts";
import { removeNetEntity, unbindRemote } from "./networked_entities.ts";
import { loseOwnership, setRemoteOwner, takeOwnership } from "./ownership_changes.ts";
import { dequantizePosition, dequantizeRotation, dequantizeVelocity } from "./quantize.ts";
import { removeRemoteCopy } from "./remote_copies.ts";
import type { RemoteRecord, ReplicationState } from "./replication_state.ts";

/** Holds longer than 1.5 server Ticks without a transform count as standing still. */
const HOLD_GAP_TICKS = 1.5;
/** Squared speed (m²/s²) below which a copy's last velocity counts as standing still (1 cm/s). */
const STILL_SPEED_SQ = 0.01 * 0.01;

/** Applies one Snapshot to the remote records (and the data of materialized copies). */
export function applySnapshot(world: World, state: ReplicationState, snapshot: Snapshot): void {
  const client = state.options.client;
  const welcome = client.welcome;
  const room = client.room;
  if (welcome === null || room === null) return;
  const holdGapMs = HOLD_GAP_TICKS * 1000 / welcome.tickRateHz;
  let listed: Set<number> | null = null;
  if (snapshot.full) listed = new Set();
  for (const spawn of snapshot.spawns) {
    if (client.localPlayers.isCharacterNetId(spawn.netId)) continue;
    listed?.add(spawn.netId);
    applySpawn(world, state, spawn, snapshot.serverTimeMs, holdGapMs);
  }
  if (listed !== null) {
    for (const record of [...state.remotes.values()]) {
      if (!listed.has(record.netId)) forgetRemote(world, state, record);
    }
  }
  for (const update of snapshot.updates) {
    if (update.owner !== null && !isConnectionPlayer(client, update.owner)) {
      const owned = state.owned.get(update.netId);
      if (owned !== undefined && !isCharacterRecord(state, owned)) {
        loseOwnership(world, state, owned, update.owner);
      }
    }
    const record = state.remotes.get(update.netId);
    if (record !== undefined) applyUpdate(world, state, record, update, snapshot, holdGapMs);
  }
  for (const netId of snapshot.despawns) {
    const record = state.remotes.get(netId);
    if (record !== undefined) forgetRemote(world, state, record);
    state.pendingOwnership.delete(netId);
    // An owned networked Entity the server despawned is gone (an Edit op, a Level change).
    const owned = state.owned.get(netId);
    if (owned !== undefined && !isCharacterRecord(state, owned)) {
      removeNetEntity(world, owned.entity);
      state.removeOwned(netId);
    }
  }
}

/**
 * Forgets a record: a Remote Copy is despawned; a bound networked Entity is unbound and keeps
 * `netRemote`, so it holds still (M10 §12.3: leaving interest).
 */
export function forgetRemote(world: World, state: ReplicationState, record: RemoteRecord): void {
  if (record.stableId === "") removeRemoteCopy(world, state, record);
  else unbindRemote(world, state, record);
  state.remotes.delete(record.netId);
}

function applySpawn(
  world: World,
  state: ReplicationState,
  spawn: EntitySpawn,
  timeMs: number,
  holdGapMs: number,
): void {
  const ours = isConnectionPlayer(state.options.client, spawn.ownerPlayerId);
  if (state.owned.has(spawn.netId)) {
    if (ours) return; // ours: its state is what this client sends
    loseOwnership(world, state, state.owned.get(spawn.netId)!, spawn.ownerPlayerId);
  }
  let record = state.remotes.get(spawn.netId);
  if (
    record !== undefined &&
    (record.stableId !== spawn.stableId ||
      (record.stableId === "" &&
        (record.owner !== spawn.ownerPlayerId || record.prefab !== spawn.prefab)))
  ) {
    // Another Entity under a reused Net Id, or a different appearance: build it again.
    forgetRemote(world, state, record);
    record = undefined;
  }
  if (record === undefined) record = state.createRemote(spawn.netId, spawn.stableId);
  if (record.owner !== spawn.ownerPlayerId) setRemoteOwner(world, record, spawn.ownerPlayerId);
  record.prefab = spawn.prefab;
  record.level = spawn.level;
  const chunkSize = state.options.client.welcome!.chunkSizeMeters;
  dequantizePosition(spawn.transform, chunkSize, record.position);
  dequantizeRotation(spawn.transform.rotation, record.rotation);
  dequantizeVelocity(spawn.velocity, record.velocity);
  record.buffer.push(timeMs, record.position, record.rotation, record.velocity, holdGapMs);
  applyBlobs(world, state, record, spawn.components, []);
  if (spawn.stableId === "") return;
  const pending = state.pendingOwnership.get(spawn.netId);
  if (ours || pending !== undefined) {
    takeOwnership(
      world,
      state,
      record,
      pending?.state ?? {
        transform: spawn.transform,
        velocity: spawn.velocity,
        components: spawn.components,
      },
      pending?.ownerPlayerId ?? spawn.ownerPlayerId,
    );
  }
}

function applyUpdate(
  world: World,
  state: ReplicationState,
  record: RemoteRecord,
  update: EntityUpdate,
  snapshot: Snapshot,
  holdGapMs: number,
): void {
  // An update naming this Player waits for its OwnershipChanged (which carries the state).
  if (update.owner !== null && !isConnectionPlayer(state.options.client, update.owner)) {
    setRemoteOwner(world, record, update.owner);
  }
  if (update.level !== null) record.level = update.level;
  if (update.transform !== null || update.velocity !== null) {
    // Only a copy that stood still (its last velocity was zero) gets the hold state: a moving
    // Owner whose update missed a server Tick (a slow Frame) is still moving, and its
    // extrapolation must not be pulled back to the old pose.
    const v = record.velocity;
    const stoodStill = v.x * v.x + v.y * v.y + v.z * v.z < STILL_SPEED_SQ;
    if (update.transform !== null) {
      const chunkSize = state.options.client.welcome!.chunkSizeMeters;
      dequantizePosition(update.transform, chunkSize, record.position);
      dequantizeRotation(update.transform.rotation, record.rotation);
    }
    if (update.velocity !== null) dequantizeVelocity(update.velocity, record.velocity);
    record.buffer.push(
      snapshot.serverTimeMs,
      record.position,
      record.rotation,
      record.velocity,
      stoodStill ? holdGapMs : Infinity,
    );
  }
  applyBlobs(world, state, record, update.components, update.removedComponents);
}

/** Decodes blobs into the record (and its copy) and removes the removed Components. */
function applyBlobs(
  world: World,
  state: ReplicationState,
  record: RemoteRecord,
  blobs: readonly ComponentBlob[],
  removed: readonly number[],
): void {
  const table = state.options.client.components;
  for (const blob of blobs) {
    const name = table.nameOf(blob.componentId);
    const component = name === undefined ? undefined : replicatedComponent(state, name);
    if (component === undefined) continue; // not replicated by this Game
    const data = decodeComponentBlob(world, component, blob.data);
    if (typeof data === "string") {
      state.log.warn(`Replicated "${component.name}" of net id ${record.netId} ignored: ${data}`);
      continue;
    }
    record.components.set(component.name, data);
    if (record.entity !== null) writeComponentData(world, record.entity, component, data);
  }
  for (const componentId of removed) {
    const name = table.nameOf(componentId);
    if (name === undefined || !record.components.delete(name)) continue;
    const entity = record.entity === null ? undefined : world.get(record.entity);
    if (entity !== undefined && replicatedComponent(state, name) !== undefined) {
      world.remove(entity, name as never);
    }
  }
}

/** The registered definition of a replicated Component name, or undefined. */
function replicatedComponent(state: ReplicationState, name: string) {
  for (const component of state.replicated) {
    if (component.name === name) return component;
  }
  return undefined;
}
