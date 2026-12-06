/**
 * The Player Characters of guest seats (M20 contract §11.5, ADR 0102): Local Players 1–3 seated in
 * the Room (`client.localPlayers`) each own a Player Character record. Their Characters, found by
 * `ReplicationOptions.findLocalPlayerCharacter`, get `netEntity { netId: playerNetId, owner:
 * playerId }` and are replicated as owned, each in its own Player's `OwnedUpdate`; the server's
 * `LocalPlayerAdded.spawn` places a Character once, as `RoomJoined.spawn` does for slot 0. A seat
 * that goes (removed, Room left, Level change) takes its record and `netEntity` with it.
 *
 * Internal module.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { LocalPlayerSeatInfo, RealtimeClient } from "../realtime/realtime_types.ts";
import { removeNetEntity } from "./networked_entities.ts";
import { reportedPrefab } from "./owned_updates.ts";
import { dequantizePosition, dequantizeRotation } from "./quantize.ts";
import type { OwnedRecord, ReplicationState } from "./replication_state.ts";

/** True when `playerId` is one of this connection's Players (the primary or a guest seat). */
export function isConnectionPlayer(client: RealtimeClient, playerId: number): boolean {
  return client.room !== null && client.localPlayers.slotOf(playerId) !== null;
}

/** True when `record` is a Player Character record (slot 0 or a guest seat's). */
export function isCharacterRecord(state: ReplicationState, record: OwnedRecord): boolean {
  if (record === state.character) return true;
  for (const guest of state.guestCharacters.values()) {
    if (guest === record) return true;
  }
  return false;
}

/**
 * Keeps one owned record per guest seat: a seat whose Character exists gets its record and
 * `netEntity`; a record whose seat is gone (or whose Character changed) is dropped.
 */
export function registerLocalPlayerCharacters(world: World, state: ReplicationState): void {
  const client = state.options.client;
  const seats = client.localPlayers.seats;
  for (const [slot, record] of [...state.guestCharacters]) {
    const seat = seats.get(slot);
    if (seat === undefined || seat.playerNetId !== record.netId) {
      removeNetEntity(world, record.entity);
      state.removeOwned(record.netId);
    }
  }
  const find = state.options.findLocalPlayerCharacter;
  if (find === null || client.room === null) return;
  for (const seat of seats.values()) {
    const id = find(world, seat.slot);
    const entity = id === null ? undefined : world.get(id);
    if (entity === undefined) continue;
    let record = state.guestCharacters.get(seat.slot);
    if (record === undefined || record.entity !== entity.id) {
      if (record !== undefined) {
        removeNetEntity(world, record.entity);
        state.removeOwned(record.netId);
      }
      record = state.createOwned(seat.playerNetId, entity.id, "", seat.playerId);
      state.addGuestCharacter(seat.slot, record);
      state.sendAccumulatorMs = Infinity; // send at the next postTick
    }
    const netEntity = entity.netEntity;
    if (netEntity === undefined) {
      world.add(entity, "netEntity", {
        netId: seat.playerNetId,
        owner: seat.playerId,
        prefab: reportedPrefab(state, entity),
      });
    } else if (netEntity.netId !== seat.playerNetId || netEntity.owner !== seat.playerId) {
      netEntity.netId = seat.playerNetId;
      netEntity.owner = seat.playerId;
    }
    applySeatSpawn(world, state, record, seat);
  }
}

/** Places a guest seat's Character at the server's spawn once (on the Room's Level only). */
function applySeatSpawn(
  world: World,
  state: ReplicationState,
  record: OwnedRecord,
  seat: LocalPlayerSeatInfo,
): void {
  const client = state.options.client;
  const welcome = client.welcome;
  const room = client.room;
  if (seat.spawn === null || state.appliedSeatSpawns.has(seat) || record.entity === null) return;
  if (welcome === null || room === null || state.options.currentLevel(world) !== room.info.level) {
    return;
  }
  state.appliedSeatSpawns.add(seat);
  const position = dequantizePosition(seat.spawn, welcome.chunkSizeMeters, { x: 0, y: 0, z: 0 });
  const rotation = dequantizeRotation(seat.spawn.rotation, { x: 0, y: 0, z: 0, w: 1 });
  state.options.applyCorrection(world, record.entity, position, rotation);
  record.teleportNext = false; // the server placed it there
  record.hasLastPosition = true;
  record.lastPosition.x = position.x;
  record.lastPosition.y = position.y;
  record.lastPosition.z = position.z;
}
