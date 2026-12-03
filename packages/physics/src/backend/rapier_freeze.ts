/**
 * Freezing Rapier bodies (M13 §8.4, PHY-24): a dynamic body in a Chunk that left the simulate ring
 * sleeps with every axis locked and its velocities zeroed until the Chunk is simulated again, so it
 * neither falls through the missing terrain nor drifts. Unfreezing restores its Axis Locks.
 *
 * @module
 */

import type { RapierSlot } from "./rapier_slots.ts";

const ZERO = { x: 0, y: 0, z: 0 };

/** Freeze or unfreeze `slot`'s dynamic body; false when there is none. */
export function freezeRapierSlot(slot: RapierSlot | undefined, frozen: boolean): boolean {
  const body = slot?.body;
  if (slot === undefined || body === null || body === undefined || !slot.dynamic) return false;
  if (slot.frozen === frozen) return true;
  slot.frozen = frozen;
  if (frozen) {
    body.setLinvel(ZERO, false);
    body.setAngvel(ZERO, false);
    body.lockTranslations(true, false);
    body.lockRotations(true, false);
    body.sleep();
    return true;
  }
  const t = slot.lockTranslation;
  const r = slot.lockRotation;
  body.setEnabledTranslations(!t.x, !t.y, !t.z, false);
  body.setEnabledRotations(!r.x, !r.y, !r.z, false);
  body.wakeUp();
  return true;
}
