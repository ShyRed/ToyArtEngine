/**
 * Reconciliation of owned Entities (M09 contract §10.6, NET-12): a Correction carries the server's
 * last accepted state. An error beyond `correctionSnapDistance` snaps in one `applyCorrection`;
 * a smaller one is spread in equal steps over `correctionSmoothingMs` worth of Ticks, each step
 * through `applyCorrection` from the current position. The velocity is taken over when the Entity
 * has `characterState`. A newer Correction replaces a pending one.
 *
 * @module
 */

import { vec3, type World } from "@toyart/core";
import type { Correction } from "../generated/protocol.g.ts";
import { resendOwnedDeltas } from "./owned_updates.ts";
import { dequantizePosition, dequantizeRotation, dequantizeVelocity } from "./quantize.ts";
import type { ReplicationState } from "./replication_state.ts";

/**
 * Starts handling a Correction for an owned Entity (M10 §6.4: any of them; ignored for other Net
 * Ids). A Correction for another owned Entity replaces a pending one. `fixedDeltaMs`
 * is the Tick length, which turns `correctionSmoothingMs` into a step count (6 at 60 Hz).
 */
export function beginCorrection(
  world: World,
  state: ReplicationState,
  correction: Correction,
  fixedDeltaMs: number,
): void {
  const owned = state.owned.get(correction.netId);
  const welcome = state.options.client.welcome;
  if (owned === undefined || welcome === null || owned.entity === null) return;
  // The server discarded the corrected update's Level, Prefab and Component deltas: send them again.
  resendOwnedDeltas(owned);
  const entity = world.get(owned.entity);
  const transform = entity?.transform;
  if (entity === undefined || transform === undefined) return;
  const target = dequantizePosition(correction.transform, welcome.chunkSizeMeters, {
    x: 0,
    y: 0,
    z: 0,
  });
  const rotation = dequantizeRotation(correction.transform.rotation, { x: 0, y: 0, z: 0, w: 1 });
  const error = vec3.sub({ x: 0, y: 0, z: 0 }, target, transform.position);
  const snap = vec3.length(error) > state.options.correctionSnapDistance;
  const steps = snap
    ? 1
    : Math.max(1, Math.round(state.options.correctionSmoothingMs / Math.max(fixedDeltaMs, 1e-6)));
  state.correction = {
    entity: owned.entity,
    step: vec3.scale(error, error, 1 / steps),
    rotation,
    remaining: steps,
  };
  const characterState = (entity as unknown as Record<string, unknown>).characterState as
    | { velocity?: { x: number; y: number; z: number } }
    | undefined;
  if (characterState?.velocity !== undefined) {
    dequantizeVelocity(correction.velocity, characterState.velocity);
  }
  // The corrected pose is the new reference for the teleport hint.
  owned.hasLastPosition = true;
  vec3.copy(owned.lastPosition, target);
}

/** Applies the next step of the pending Correction (`net.correct`, once per Tick). */
export function stepCorrection(world: World, state: ReplicationState): void {
  const correction = state.correction;
  if (correction === null) return;
  const transform = world.get(correction.entity)?.transform;
  if (transform === undefined) {
    state.correction = null;
    return;
  }
  const position = vec3.add(state.scratchPosition, transform.position, correction.step);
  const rotation = state.scratchRotation;
  rotation.x = correction.rotation.x;
  rotation.y = correction.rotation.y;
  rotation.z = correction.rotation.z;
  rotation.w = correction.rotation.w;
  state.options.applyCorrection(world, correction.entity, position, rotation);
  correction.remaining -= 1;
  if (correction.remaining <= 0) state.correction = null;
}
