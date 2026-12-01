/**
 * The owned side of replication (M09 contract §10.5, §10.6): registering the local Player
 * Character under the Room's `playerNetId`, and building one Owned Update per send with the
 * quantized transform, velocity, the teleport hint, Level and Prefab on the first update and on
 * change, and only the Component blobs whose bytes changed.
 *
 * @module
 */

import { type Entity, type EntityId, vec3, type World } from "@toyart/core";
import type {
  ComponentBlob,
  NetTransform,
  NetVector,
  OwnedEntityState,
} from "../generated/protocol.g.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import { encodeComponentBlob, equalBytes } from "./component_blobs.ts";
import { quantizePosition, quantizeRotation, quantizeVelocity } from "./quantize.ts";
import type { OwnedRecord, ReplicationState } from "./replication_state.ts";
import { TELEPORT_HINT_DISTANCE_M } from "./replication_types.ts";

/**
 * Bytes an OwnedUpdate needs besides its blobs and removed ids, as an upper bound: the envelope,
 * `clientSeq`, `playerId`, the one entity's Net Id, transform, velocity, teleport flag, Level and
 * Prefab strings (128 code units each) and the array headers. The JSON debug form spells field
 * names and may escape every string character.
 */
const OWNED_UPDATE_HEADER_BYTES = { msgpack: 1024, json: 2048 } as const;

/** Upper bound of one blob's bytes besides its data: array header, id and bin header, or the JSON object. */
const BLOB_OVERHEAD_BYTES = { msgpack: 16, json: 48 } as const;

/** Upper bound of one removed Component id. */
const REMOVED_ID_BYTES = { msgpack: 6, json: 8 } as const;

/** Untyped Component access for names this package does not import (physics, world). */
type ComponentBag = Record<string, unknown>;

/**
 * Gives the local Player Character its `netEntity` (Net Id = `RoomJoined.playerNetId`, Owner =
 * this Player) and keeps {@link ReplicationState.owned} pointing at it.
 */
export function registerPlayerCharacter(world: World, state: ReplicationState): void {
  const room = state.options.client.room;
  if (room === null) return;
  const id = state.options.findPlayerCharacter(world);
  const entity = id === null ? undefined : world.get(id);
  if (entity === undefined) return;
  const owned = state.owned;
  if (owned === null || owned.entity !== entity.id || owned.netId !== room.playerNetId) {
    if (owned !== null && owned.entity !== entity.id) releaseOwned(world, owned.entity);
    const next = createOwned(room.playerNetId, entity.id);
    if (owned !== null && owned.netId === room.playerNetId) {
      // A new Player Character under the same Net Id (Level reload or switch): the server still
      // holds the old one's pose and Components. Keep the position reference so a jump to a far
      // spawn point carries the teleport hint, and list every absent Component as removed.
      next.hasLastPosition = owned.hasLastPosition;
      vec3.copy(next.lastPosition, owned.lastPosition);
      next.lastSentElapsed = owned.lastSentElapsed;
      next.resendRemovals = true;
    }
    state.owned = next;
    state.ownedNetIds.length = 0;
    state.ownedNetIds.push(room.playerNetId);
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

/** Forgets the owned Entity (Room left): its `netEntity` is removed when it is still alive. */
export function clearOwned(world: World, state: ReplicationState): void {
  if (state.owned !== null) releaseOwned(world, state.owned.entity);
  state.owned = null;
  state.ownedNetIds.length = 0;
}

/** Sends again what a fresh server baseline needs: Level, Prefab, every blob and every removal. */
export function resetOwnedBaseline(state: ReplicationState): void {
  const owned = state.owned;
  if (owned === null) return;
  owned.hasLastPosition = false;
  resendOwnedDeltas(owned);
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

/**
 * Sends one OwnedUpdate for the owned Entity when the send period (1 / `tickRateHz`, in simulated
 * time) elapsed. `elapsed` is the Tick's simulated seconds, `dtMs` its length.
 */
export function sendOwnedUpdate(
  world: World,
  state: ReplicationState,
  elapsed: number,
  dtMs: number,
): void {
  const client = state.options.client;
  const owned = state.owned;
  const room = client.room;
  const welcome = client.welcome;
  if (owned === null || room === null || welcome === null) return;
  const periodMs = 1000 / welcome.tickRateHz;
  state.sendAccumulatorMs += dtMs;
  if (state.sendAccumulatorMs + 1e-6 < periodMs) return;
  state.sendAccumulatorMs = state.sendAccumulatorMs - periodMs >= periodMs
    ? 0
    : state.sendAccumulatorMs - periodMs;
  if (client.status !== "connected") return;
  const entity = world.get(owned.entity);
  const transform = entity?.transform;
  if (entity === undefined || transform === undefined) return;

  const netTransform: NetTransform = { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 };
  quantizePosition(transform.position, welcome.chunkSizeMeters, netTransform);
  netTransform.rotation = quantizeRotation(transform.rotation);
  const teleport = owned.hasLastPosition &&
    vec3.distance(transform.position, owned.lastPosition) > TELEPORT_HINT_DISTANCE_M;
  const velocity = velocityOf(entity, owned, transform.position, elapsed, teleport, state);
  const netVelocity: NetVector = quantizeVelocity(velocity, { x: 0, y: 0, z: 0 });
  const level = state.options.currentLevel(world);
  const components: ComponentBlob[] = [];
  const removedComponents: number[] = [];
  if (collectBlobs(world, state, owned, entity, components, removedComponents)) {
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
  state.clientSeq = (state.clientSeq + 1) >>> 0;
  client.send({
    type: "OwnedUpdate",
    data: { clientSeq: state.clientSeq, playerId: room.playerId, entities: [entityState] },
  });
  owned.sentOnce = true;
  owned.lastLevel = level;
  owned.hasLastPosition = true;
  vec3.copy(owned.lastPosition, transform.position);
  owned.lastSentElapsed = elapsed;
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
 * byte budget of one message (`Welcome.maxMessageBytes`): a server closes a larger message with
 * 1009. A changed blob or removal that does not fit is neither sent nor recorded, so it still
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
): boolean {
  const client = state.options.client;
  const maxBytes = client.welcome?.maxComponentBytes ?? 4096;
  const encoding = client.encoding;
  let budget = (client.welcome?.maxMessageBytes ?? 65536) - OWNED_UPDATE_HEADER_BYTES[encoding];
  let full = false;
  const bag = entity as unknown as ComponentBag;
  for (const component of state.replicated) {
    const componentId = client.components.idOf(component.name);
    if (componentId === undefined) continue; // not in the Room's table
    const data = bag[component.name];
    if (data === undefined) {
      if ((!owned.resendRemovals && !owned.blobs.has(component.name)) || full) continue;
      if (budget < REMOVED_ID_BYTES[encoding]) {
        full = true;
        continue;
      }
      budget -= REMOVED_ID_BYTES[encoding];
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
    if (cost > budget) {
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
    budget -= cost;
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
function reportedPrefab(state: ReplicationState, entity: Entity): string {
  const instance = (entity as unknown as ComponentBag).prefabInstance as
    | { readonly prefab?: string; readonly path?: string }
    | undefined;
  if (instance?.prefab !== undefined && instance.prefab !== "" && instance.path === "") {
    return instance.prefab;
  }
  return state.options.playerPrefab;
}

function createOwned(netId: number, entity: EntityId): OwnedRecord {
  return {
    netId,
    entity,
    sentOnce: false,
    lastLevel: "",
    hasLastPosition: false,
    lastPosition: { x: 0, y: 0, z: 0 },
    lastSentElapsed: 0,
    blobs: new Map(),
    resendRemovals: false,
    warned: new Set(),
  };
}

function releaseOwned(world: World, id: EntityId): void {
  const entity = world.get(id);
  if (entity !== undefined && entity.netEntity !== undefined) world.remove(entity, "netEntity");
}
