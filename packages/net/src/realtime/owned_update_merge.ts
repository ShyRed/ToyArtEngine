/**
 * Folding queued `OwnedUpdate`s into one under backpressure (M09 contract §7.2): every update is a
 * delta (Level and Prefab only on change, blobs only when their bytes changed, removals and the
 * teleport hint once), so a dropped update would lose them for good. The merge keeps the newest
 * pose and every delta of the older updates that a newer one does not supersede.
 *
 * Internal module.
 *
 * @module
 */

import type { ComponentBlob, OwnedEntityState, OwnedUpdate } from "../generated/protocol.g.ts";

/**
 * One update carrying `newer`'s `clientSeq`, `playerId` and poses plus the deltas of `older`, per
 * Net Id:
 *
 * - `transform`, `velocity`: the newer ones.
 * - `teleport`: true when either is.
 * - `level`, `prefab`: the newer non-null value, else the older one.
 * - `components`: the union, the newer blob winning per Component id; an older blob of a Component
 *   the newer update removes is dropped.
 * - `removedComponents`: the older ids the newer update does not send again, plus the newer ids.
 *
 * An entity present only in `older` is carried over. Neither input is modified.
 */
export function mergeOwnedUpdates(older: OwnedUpdate, newer: OwnedUpdate): OwnedUpdate {
  const newerById = new Map<number, OwnedEntityState>();
  for (const entity of newer.entities) newerById.set(entity.netId, entity);
  const entities: OwnedEntityState[] = [];
  const merged = new Set<number>();
  for (const old of older.entities) {
    const next = newerById.get(old.netId);
    entities.push(next === undefined ? old : mergeEntity(old, next));
    merged.add(old.netId);
  }
  for (const entity of newer.entities) {
    if (!merged.has(entity.netId)) entities.push(entity);
  }
  return { clientSeq: newer.clientSeq, playerId: newer.playerId, entities };
}

function mergeEntity(older: OwnedEntityState, newer: OwnedEntityState): OwnedEntityState {
  const newerRemoved = new Set(newer.removedComponents);
  const newerSent = new Set(newer.components.map((blob) => blob.componentId));
  const components: ComponentBlob[] = [];
  for (const blob of older.components) {
    if (!newerSent.has(blob.componentId) && !newerRemoved.has(blob.componentId)) {
      components.push(blob);
    }
  }
  components.push(...newer.components);
  const removed = new Set<number>();
  for (const id of older.removedComponents) {
    if (!newerSent.has(id)) removed.add(id);
  }
  for (const id of newer.removedComponents) removed.add(id);
  return {
    netId: newer.netId,
    transform: newer.transform,
    velocity: newer.velocity,
    teleport: older.teleport || newer.teleport,
    level: newer.level ?? older.level,
    prefab: newer.prefab ?? older.prefab,
    components,
    removedComponents: [...removed],
  };
}
