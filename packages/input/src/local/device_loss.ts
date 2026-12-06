/**
 * Device loss and restore (M20 §4.3): a slot whose device is `{ kind: "gamepad", pad }` becomes
 * `deviceLost` in the `input.poll` where its pad is null or not connected; while any slot is lost,
 * a join-button press on a gamepad no active slot owns restores a lost slot with that pad (its
 * index may differ from the old one; see {@link restoreSlotFor}). Slot 0 while `any`, keyboard, touch and `none` devices
 * are never lost.
 *
 * These are pure decisions over the {@link DeviceAssignment}; the driver applies them (releases the
 * Input, swaps adapters, emits the events). Allocation-free.
 *
 * @module
 */

import type { GamepadLike } from "../devices/device_targets.ts";
import type { DeviceAssignment } from "./device_assignment.ts";
import { LOCAL_PLAYER_MAX } from "./local_player_types.ts";

/** True when the pad at `index` is present: not null and connected. */
export function padPresent(pads: readonly (GamepadLike | null)[], index: number): boolean {
  const pad = index < pads.length ? pads[index] : null;
  return pad !== null && pad !== undefined && pad.connected;
}

/**
 * The lowest active slot whose gamepad disappeared, or -1. The driver marks it lost and asks
 * again until -1.
 */
export function nextLostSlot(
  assignment: DeviceAssignment,
  pads: readonly (GamepadLike | null)[],
): number {
  for (let slot = 0; slot < LOCAL_PLAYER_MAX; slot++) {
    const device = assignment.device(slot);
    if (device === null || device.kind !== "gamepad" || assignment.isLost(slot)) continue;
    if (!padPresent(pads, device.pad)) return slot;
  }
  return -1;
}

/**
 * The lost slot a join-button press on the pad at `index` restores, or -1: the lost slot that
 * still owns that pad (its own controller came back), else the lowest lost slot; -1 when an
 * active slot owns the pad (the press is that Player's). Preferring the owner keeps a pad index
 * from ever belonging to two slots (implementation note to §4.3).
 */
export function restoreSlotFor(assignment: DeviceAssignment, index: number): number {
  const lost = assignment.lowestLostSlot();
  if (lost < 0) return -1;
  const owner = assignment.padOwner(index);
  if (owner >= 0) return assignment.isLost(owner) ? owner : -1;
  return lost;
}
