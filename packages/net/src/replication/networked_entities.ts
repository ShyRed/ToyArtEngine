/**
 * Networked Level and Edit Layer Entities on the client (M10 contract §12.3, ADR 0074): holding
 * them while in a Room until the server binds them, binding a Snapshot spawn by Stable ID, making
 * a bound Entity remote (`netRemote`, a kinematic body, `networkedStrip`) or local again, and
 * releasing everything when the Room ends.
 *
 * A remote body becomes `kinematicPosition` so interpolation drives it; the kind it had is kept in
 * `netRemote.restoreKind` and comes back when this client becomes the Owner. Physics is never
 * imported: `rigidBody` is reached by name with plain data. The body kind changes only when the
 * owner relation changes, never per Tick.
 *
 * Offline nothing here runs (invariant 7).
 *
 * @module
 */

import type { ComponentName, Entity, EntityId, World } from "@toyart/core";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import { writeComponentData } from "./component_blobs.ts";
import type { RemoteRecord, ReplicationState } from "./replication_state.ts";

/** The part of `rigidBody` this module reads and writes. */
interface BodyData {
  kind: string;
  velocity?: { x: number; y: number; z: number };
}

/** Body kinds a remote copy keeps as they are (they do not simulate on their own). */
const KEPT_KINDS: ReadonlySet<string> = new Set(["kinematicPosition", "fixed"]);

/** The `rigidBody` data of an Entity (untyped: this package does not import physics). */
export function bodyOf(entity: Entity): BodyData | undefined {
  return (entity as unknown as Record<string, unknown>).rigidBody as BodyData | undefined;
}

/**
 * Makes an Entity remote: `netRemote` (keeping the first `restoreKind`), a `kinematicPosition`
 * body when it simulated on its own, and the `networkedStrip` Components removed. Works inside
 * phases: a second call before the flush sees the pending `netRemote` and keeps its kind.
 */
export function makeRemote(world: World, state: ReplicationState, entity: Entity): void {
  const remote = world.ensure(entity, "netRemote");
  const body = bodyOf(entity);
  if (body !== undefined && !KEPT_KINDS.has(body.kind)) {
    remote.restoreKind = body.kind;
    body.kind = "kinematicPosition";
  }
  const bag = entity as unknown as Record<string, unknown>;
  for (const name of state.options.networkedStrip) {
    if (bag[name] !== undefined) world.remove(entity, name as ComponentName);
  }
}

/** Makes an Entity local: the body kind in `netRemote.restoreKind` comes back, `netRemote` goes. */
export function makeLocal(world: World, entity: Entity): void {
  const remote = entity.netRemote;
  const body = bodyOf(entity);
  if (remote !== undefined && remote.restoreKind !== "" && body !== undefined) {
    body.kind = remote.restoreKind;
  }
  world.remove(entity, "netRemote");
}

/** Writes `netEntity` of a bound Entity. */
export function markNetEntity(
  world: World,
  entity: Entity,
  netId: number,
  owner: number,
  prefab: string,
): void {
  const netEntity = world.ensure(entity, "netEntity");
  netEntity.netId = netId;
  netEntity.owner = owner;
  netEntity.prefab = prefab;
}

/** The live root Entity with this Stable ID, or undefined. */
export function entityByStableId(world: World, stableId: string): Entity | undefined {
  const id = world.resource("stableIds").get(stableId);
  return id === undefined ? undefined : world.get(id);
}

/**
 * Binds a remote record with a Stable ID to the Entity of the current World that has it: marks it
 * (`netEntity`, `netRemote`, kinematic), writes the last received replicated data, and lets
 * interpolation drive it. No such Entity: TAE8115 once per Stable ID, and the record waits.
 */
export function bindRemote(world: World, state: ReplicationState, record: RemoteRecord): void {
  const entity = entityByStableId(world, record.stableId);
  if (entity === undefined || state.remotesByEntity.has(entity.id)) {
    warnMissing(state, record.stableId, record.netId);
    return;
  }
  record.entity = entity.id;
  state.remotesByEntity.set(entity.id, record);
  markNetEntity(world, entity, record.netId, record.owner, record.prefab);
  makeRemote(world, state, entity);
  for (const component of state.replicated) {
    const data = record.components.get(component.name);
    if (data !== undefined) writeComponentData(world, entity.id, component, data);
  }
}

/**
 * Unbinds a remote record's Entity (leaving interest, or the record is dropped): `netEntity` goes,
 * `netRemote` stays, so the Entity holds still until it is bound again.
 */
export function unbindRemote(world: World, state: ReplicationState, record: RemoteRecord): void {
  if (record.entity === null) return;
  const entity = world.get(record.entity);
  if (entity !== undefined) world.remove(entity, "netEntity");
  state.remotesByEntity.delete(record.entity);
  record.entity = null;
}

/**
 * Holding (M10 §12.3): while in a Room, every networked Entity that is neither bound nor held gets
 * `netRemote` and a kinematic body, so it does not simulate before the server binds it.
 */
export function holdNetworked(world: World, state: ReplicationState): void {
  const query = state.unheldNetworked;
  if (query === null || query.size === 0) return;
  const entities = query.entities;
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i];
    if (state.remotesByEntity.has(entity.id) || state.ownedByEntity.has(entity.id)) continue;
    makeRemote(world, state, entity);
  }
}

/**
 * The Room ended: every networked Entity simulates locally again (body kind restored,
 * `netRemote` and `netEntity` removed).
 */
export function releaseNetworked(world: World, state: ReplicationState): void {
  const query = state.heldNetworked;
  if (query === null || query.size === 0) return;
  for (const entity of query.entities) {
    makeLocal(world, entity);
    if (entity.netEntity !== undefined) world.remove(entity, "netEntity");
  }
}

/** Removes `netEntity` from an Entity when it is still alive. */
export function removeNetEntity(world: World, id: EntityId | null): void {
  const entity = id === null ? undefined : world.get(id);
  if (entity !== undefined && entity.netEntity !== undefined) world.remove(entity, "netEntity");
}

function warnMissing(state: ReplicationState, stableId: string, netId: number): void {
  if (state.warnedStableIds.has(stableId)) return;
  state.warnedStableIds.add(stableId);
  state.log.warn(realtimeErrors.networkedEntityMissing({ stableId, netId }));
}
