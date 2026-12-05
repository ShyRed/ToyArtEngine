/**
 * The per-Frame spatial update (AUD-04, M14 contract §7.3): every spatial voice's panner gets its
 * source's listener-space position. A voice that follows an Entity reads its `transform.position`
 * (the float64 World Position); a despawned Entity leaves the voice at its last position. Only
 * voices whose source moved more than SPATIAL_EPSILON_M, or all of them when the listener moved,
 * are written. Allocation-free.
 *
 * @module
 */

import type { World } from "@toyart/core";
import { SPATIAL_EPSILON_M } from "../audio_constants.ts";
import type { VoiceSlot } from "../voices/voice_slots.ts";
import type { ListenerState } from "./listener_pose.ts";
import {
  distanceSquared,
  listenerYaw,
  type MutableVec3,
  toListenerSpace,
} from "./listener_space.ts";

const EPSILON_SQ = SPATIAL_EPSILON_M * SPATIAL_EPSILON_M;
const scratch: MutableVec3 = { x: 0, y: 0, z: 0 };

/** Refreshes `slot.position` from the followed Entity (if alive and transformed). */
function followEntity(slot: VoiceSlot, world: World | null): void {
  const entity = slot.entity;
  if (entity === null) return;
  if (world !== null && !world.isAlive(entity)) {
    slot.entity = null;
    return;
  }
  const position = entity.transform?.position;
  if (position === undefined) return;
  slot.position.x = position.x;
  slot.position.y = position.y;
  slot.position.z = position.z;
}

/** Writes the panner position of every spatial voice that needs it; clears `listener.moved`. */
export function updateSpatialVoices(
  world: World | null,
  slots: readonly VoiceSlot[],
  listener: ListenerState,
): void {
  const listenerMoved = listener.moved;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const panner = slot.panner;
    if (panner === null || (slot.state !== "playing" && slot.state !== "stopping")) continue;
    if (slot.request === null || slot.request.spatial === null) continue;
    followEntity(slot, world);
    if (
      slot.written && !listenerMoved &&
      distanceSquared(slot.position, slot.lastWritten) <= EPSILON_SQ
    ) continue;
    writePanner(slot, panner, listener);
  }
  listener.moved = false;
}

/** Writes a spatial voice's panner position now (called when the voice starts). */
export function writeSpatialVoice(slot: VoiceSlot, listener: ListenerState): void {
  if (slot.panner === null) return;
  followEntity(slot, null);
  writePanner(slot, slot.panner, listener);
}

function writePanner(slot: VoiceSlot, panner: PannerNode, listener: ListenerState): void {
  toListenerSpace(
    slot.position,
    listener.position,
    listener.forward,
    listener.stereoWidth,
    scratch,
  );
  panner.positionX.value = scratch.x;
  panner.positionY.value = scratch.y;
  panner.positionZ.value = scratch.z;
  slot.yaw = listenerYaw(scratch);
  slot.lastWritten.x = slot.position.x;
  slot.lastWritten.y = slot.position.y;
  slot.lastWritten.z = slot.position.z;
  slot.written = true;
}
