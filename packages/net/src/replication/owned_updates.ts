/**
 * The owned side of replication (M09 contract §10.5, §10.6; M10 §6.4, §12.3): registering the
 * local Player Character under the Room's `playerNetId`, and building one Owned Update per send
 * with every owned Entity (the Player Character first, then granted and delegated Entities in
 * turn, at most {@link MAX_OWNED_PER_UPDATE}): the quantized transform, velocity, the teleport
 * hint, Level and Prefab on the first update and on change, and only the Component blobs whose
 * bytes changed. Nothing is sent between `LevelChange` and `LevelStart` (M10 §11.2). M20 §11.5:
 * each of the connection's Players (the primary and its guest seats) gets its own OwnedUpdate per
 * send, with its `playerId`, its Player Character first and the other Entities it owns.
 *
 * @module
 */

import { type Entity, vec3, type World } from "@toyart/core";
import type {
  ComponentBlob,
  NetTransform,
  NetVector,
  OwnedEntityState,
} from "../generated/protocol.g.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import { encodeComponentBlob, equalBytes } from "./component_blobs.ts";
import { removeNetEntity } from "./networked_entities.ts";
import { quantizePosition, quantizeRotation, quantizeVelocity } from "./quantize.ts";
import type { OwnedRecord, ReplicationState } from "./replication_state.ts";
import { TELEPORT_HINT_DISTANCE_M } from "./replication_types.ts";

/** Most owned Entities in one OwnedUpdate (the protocol's limit); more are sent in turn. */
export const MAX_OWNED_PER_UPDATE = 32;

/**
 * Bytes an OwnedUpdate needs besides its blobs and removed ids, as an upper bound: the envelope,
 * `clientSeq`, `playerId`, the first entity's Net Id, transform, velocity, teleport flag, Level and
 * Prefab strings (128 code units each) and the array headers. The JSON debug form spells field
 * names and may escape every string character.
 */
const OWNED_UPDATE_HEADER_BYTES = { msgpack: 1024, json: 2048 } as const;

/** Upper bound of each further entity's bytes besides its blobs and removed ids. */
const OWNED_ENTITY_HEADER_BYTES = { msgpack: 960, json: 1920 } as const;

/** Upper bound of one blob's bytes besides its data: array header, id and bin header, or the JSON object. */
const BLOB_OVERHEAD_BYTES = { msgpack: 16, json: 48 } as const;

/** Upper bound of one removed Component id. */
const REMOVED_ID_BYTES = { msgpack: 6, json: 8 } as const;

/** Untyped Component access for names this package does not import (physics, world). */
type ComponentBag = Record<string, unknown>;

/**
 * Gives the local Player Character its `netEntity` (Net Id = `RoomJoined.playerNetId`, Owner =
 * this Player) and keeps {@link ReplicationState.character} pointing at it.
 */
export function registerPlayerCharacter(world: World, state: ReplicationState): void {
  const room = state.options.client.room;
  if (room === null) return;
  const id = state.options.findPlayerCharacter(world);
  const entity = id === null ? undefined : world.get(id);
  if (entity === undefined) return;
  const owned = state.character;
  if (owned === null || owned.entity !== entity.id || owned.netId !== room.playerNetId) {
    if (owned !== null && owned.entity !== entity.id) removeNetEntity(world, owned.entity);
    const next = state.createOwned(room.playerNetId, entity.id);
    if (owned !== null && owned.netId === room.playerNetId) {
      // A new Player Character under the same Net Id (Level reload or switch): the server still
      // holds the old one's pose and Components. Keep the position reference so a jump to a far
      // spawn point carries the teleport hint, and list every absent Component as removed.
      next.hasLastPosition = owned.hasLastPosition;
      vec3.copy(next.lastPosition, owned.lastPosition);
      next.lastSentElapsed = owned.lastSentElapsed;
      next.resendRemovals = true;
    }
    if (owned !== null) state.removeOwned(owned.netId);
    state.addOwned(next, true);
    state.sendAccumulatorMs = Infinity; // send at the next postTick
  }
  const netEntity = entity.netEntity;
  if (netEntity === undefined) {
    world.add(entity, "netEntity", {
      netId: room.playerNetId,
      owner: room.playerId,
      prefab: reportedPrefab(state, entity),
    });
  } else if (netEntity.netId !== room.playerNetId || netEntity.owner !== room.playerId) {
    netEntity.netId = room.playerNetId;
    netEntity.owner = room.playerId;
    netEntity.prefab = reportedPrefab(state, entity);
  }
}

/**
 * Forgets every owned Entity (Room left or changed): `netEntity` is removed from those still
 * alive. Networked Entities keep their body kind (they were local).
 */
export function clearOwned(world: World, state: ReplicationState): void {
  for (const record of [...state.owned.values()]) {
    removeNetEntity(world, record.entity);
    state.removeOwned(record.netId);
  }
  state.sendCursor = 0;
}

/**
 * Sends again what a fresh server baseline needs, for every owned Entity (a Welcome: a new or
 * resumed connection). The next update carries the teleport hint: the server holds the last pose it
 * accepted, and updates sent on the dropped connection may be lost, so the client cannot know how
 * far the Entity moved since. Without the hint, a teleport around a resume (a slow page drops its
 * connection to resync while the new place's Chunks arrive) was corrected back (TAE8907) and the
 * Player Character fell where no Chunk was built.
 */
export function resetOwnedBaseline(state: ReplicationState): void {
  for (const owned of state.owned.values()) {
    owned.hasLastPosition = false;
    owned.teleportNext = true;
    resendOwnedDeltas(owned);
  }
}

/**
 * Marks every delta as unsent, keeping the position reference of the teleport hint: the next
 * update carries Level, Prefab, every current blob and every absent replicated Component as
 * removed. Used after a Correction, because the server discards a corrected update's deltas.
 */
export function resendOwnedDeltas(owned: OwnedRecord): void {
  owned.sentOnce = false;
  owned.blobs.clear();
  owned.resendRemovals = true;
}

/** The OwnedUpdate of one of the connection's Players being built. */
interface PlayerUpdate {
  readonly entities: OwnedEntityState[];
  readonly budget: { bytes: number };
}

/**
 * Sends one OwnedUpdate per Player of this connection with its owned Entities when the send
 * period (1 / `tickRateHz`, in simulated time) elapsed. `elapsed` is the Tick's simulated
 * seconds, `dtMs` its length.
 */
export function sendOwnedUpdate(
  world: World,
  state: ReplicationState,
  elapsed: number,
  dtMs: number,
): void {
  const client = state.options.client;
  const room = client.room;
  const welcome = client.welcome;
  if (state.owned.size === 0 || room === null || welcome === null) return;
  const periodMs = 1000 / welcome.tickRateHz;
  state.sendAccumulatorMs += dtMs;
  if (state.sendAccumulatorMs + 1e-6 < periodMs) return;
  state.sendAccumulatorMs = state.sendAccumulatorMs - periodMs >= periodMs
    ? 0
    : state.sendAccumulatorMs - periodMs;
  if (client.status !== "connected" || state.levelPaused) return;

  const encoding = client.encoding;
  // The primary Player's update first, then each guest seat's (Map order is insertion order).
  const updates = new Map<number, PlayerUpdate>();
  const updateOf = (playerId: number): PlayerUpdate => {
    let update = updates.get(playerId);
    if (update === undefined) {
      update = {
        entities: [],
        budget: { bytes: welcome.maxMessageBytes - OWNED_UPDATE_HEADER_BYTES[encoding] },
      };
      updates.set(playerId, update);
    }
    return update;
  };
  /** Adds a record to its Player's update; false when that update is full. */
  const add = (record: OwnedRecord): boolean => {
    // A guest seat removed since the last receive: its Player id would close the connection.
    if (client.localPlayers.slotOf(record.ownerPlayerId) === null) return true;
    const update = updateOf(record.ownerPlayerId);
    if (update.entities.length >= MAX_OWNED_PER_UPDATE) return false;
    if (update.entities.length > 0) {
      if (update.budget.bytes < OWNED_ENTITY_HEADER_BYTES[encoding]) return false;
      update.budget.bytes -= OWNED_ENTITY_HEADER_BYTES[encoding];
    }
    const entityState = ownedState(world, state, record, elapsed, update.budget);
    if (entityState !== null) update.entities.push(entityState);
    return true;
  };
  updateOf(room.playerId);
  if (state.character !== null) add(state.character);
  for (const record of state.guestCharacters.values()) add(record);
  const others = state.ownedOthers;
  let sent = 0;
  for (let i = 0; i < others.length; i++) {
    if (!add(others[(state.sendCursor + i) % others.length])) break;
    sent += 1;
  }
  state.sendCursor = others.length === 0 ? 0 : (state.sendCursor + sent) % others.length;
  for (const [playerId, update] of updates) {
    if (update.entities.length === 0) continue;
    state.clientSeq = (state.clientSeq + 1) >>> 0;
    client.send({
      type: "OwnedUpdate",
      data: { clientSeq: state.clientSeq, playerId, entities: update.entities },
    });
  }
}

/** One owned Entity's state for an update (and its record updated as sent), or null when it is not alive. */
function ownedState(
  world: World,
  state: ReplicationState,
  owned: OwnedRecord,
  elapsed: number,
  budget: { bytes: number },
): OwnedEntityState | null {
  const welcome = state.options.client.welcome!;
  const entity = owned.entity === null ? undefined : world.get(owned.entity);
  const transform = entity?.transform;
  if (entity === undefined || transform === undefined) return null;

  const netTransform: NetTransform = { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 };
  quantizePosition(transform.position, welcome.chunkSizeMeters, netTransform);
  netTransform.rotation = quantizeRotation(transform.rotation);
  const teleport = owned.teleportNext || (owned.hasLastPosition &&
    vec3.distance(transform.position, owned.lastPosition) > TELEPORT_HINT_DISTANCE_M);
  const velocity = velocityOf(entity, owned, transform.position, elapsed, teleport, state);
  const netVelocity: NetVector = quantizeVelocity(velocity, { x: 0, y: 0, z: 0 });
  const level = state.options.currentLevel(world);
  const components: ComponentBlob[] = [];
  const removedComponents: number[] = [];
  if (collectBlobs(world, state, owned, entity, components, removedComponents, budget)) {
    owned.resendRemovals = false;
  }
  const entityState: OwnedEntityState = {
    netId: owned.netId,
    transform: netTransform,
    velocity: netVelocity,
    teleport,
    level: !owned.sentOnce || level !== owned.lastLevel ? level : null,
    prefab: owned.sentOnce ? null : entity.netEntity?.prefab ?? reportedPrefab(state, entity),
    components,
    removedComponents,
  };
  owned.sentOnce = true;
  owned.lastLevel = level;
  owned.hasLastPosition = true;
  owned.teleportNext = false;
  vec3.copy(owned.lastPosition, transform.position);
  owned.lastSentElapsed = elapsed;
  return entityState;
}

/** `characterState.velocity`, else `rigidBody.velocity`, else derived from the last sent position. */
function velocityOf(
  entity: Entity,
  owned: OwnedRecord,
  position: Readonly<{ x: number; y: number; z: number }>,
  elapsed: number,
  teleport: boolean,
  state: ReplicationState,
) {
  const bag = entity as unknown as ComponentBag;
  const own = (bag.characterState ?? bag.rigidBody) as { velocity?: unknown } | undefined;
  const velocity = own?.velocity as { x: number; y: number; z: number } | undefined;
  if (velocity !== undefined) return velocity;
  const out = state.scratchVelocity;
  const seconds = elapsed - owned.lastSentElapsed;
  if (!owned.hasLastPosition || teleport || seconds <= 0) return vec3.set(out, 0, 0, 0);
  vec3.sub(out, position, owned.lastPosition);
  return vec3.scale(out, out, 1 / seconds);
}

/**
 * Changed blobs into `components`, Components gone since the last send into `removed`, within the
 * byte budget left in the message (`Welcome.maxMessageBytes`): a server closes a larger message
 * with 1009. A changed blob or removal that does not fit is neither sent nor recorded, so it still
 * counts as changed and goes out with a later send. With `owned.resendRemovals` every replicated
 * Component the Entity lacks is listed as removed (the server ignores ids it does not store).
 * Returns false when something did not fit.
 */
function collectBlobs(
  world: World,
  state: ReplicationState,
  owned: OwnedRecord,
  entity: Entity,
  components: ComponentBlob[],
  removed: number[],
  budget: { bytes: number },
): boolean {
  const client = state.options.client;
  const maxBytes = client.welcome?.maxComponentBytes ?? 4096;
  const encoding = client.encoding;
  let full = false;
  const bag = entity as unknown as ComponentBag;
  for (const component of state.replicated) {
    const componentId = client.components.idOf(component.name);
    if (componentId === undefined) continue; // not in the Room's table
    const data = bag[component.name];
    if (data === undefined) {
      if ((!owned.resendRemovals && !owned.blobs.has(component.name)) || full) continue;
      if (budget.bytes < REMOVED_ID_BYTES[encoding]) {
        full = true;
        continue;
      }
      budget.bytes -= REMOVED_ID_BYTES[encoding];
      owned.blobs.delete(component.name);
      removed.push(componentId);
      continue;
    }
    if (full) continue;
    const bytes = encodeComponentBlob(world, component, data, state.writer, maxBytes);
    if (typeof bytes === "string") {
      if (!owned.warned.has(component.name)) {
        owned.warned.add(component.name);
        state.log.warn(realtimeErrors.componentNotReplicable({
          component: component.name,
          netId: owned.netId,
          reason: bytes,
        }));
      }
      continue;
    }
    const last = owned.blobs.get(component.name);
    if (last !== undefined && equalBytes(last, bytes)) continue;
    const cost = blobBytes(bytes.length, encoding);
    if (cost > budget.bytes) {
      if (components.length > 0 || removed.length > 0) {
        full = true; // the rest waits for the next send
      } else if (!owned.warned.has(component.name)) {
        // Even an otherwise empty update cannot carry it.
        owned.warned.add(component.name);
        state.log.warn(realtimeErrors.componentNotReplicable({
          component: component.name,
          netId: owned.netId,
          reason:
            `the blob does not fit in one message of ${client.welcome?.maxMessageBytes} bytes`,
        }));
      }
      continue;
    }
    budget.bytes -= cost;
    const copy = bytes.slice();
    owned.blobs.set(component.name, copy);
    components.push({ componentId, data: copy });
  }
  return !full;
}

/** Upper bound of a blob's bytes in an OwnedUpdate (base64 in the JSON debug form). */
function blobBytes(dataBytes: number, encoding: "msgpack" | "json"): number {
  const data = encoding === "json" ? Math.ceil(dataBytes / 3) * 4 : dataBytes;
  return data + BLOB_OVERHEAD_BYTES[encoding];
}

/** The Prefab reported for the Player Character: its Prefab instance root, else the option. */
export function reportedPrefab(state: ReplicationState, entity: Entity): string {
  const instance = (entity as unknown as ComponentBag).prefabInstance as
    | { readonly prefab?: string; readonly path?: string }
    | undefined;
  if (instance?.prefab !== undefined && instance.prefab !== "" && instance.path === "") {
    return instance.prefab;
  }
  return state.options.playerPrefab;
}
