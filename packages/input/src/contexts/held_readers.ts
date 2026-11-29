/**
 * Selective suppression on a routing change (INP-06, M05 contract §8.3 rule 4 and its
 * implementation note): before and after a recompilation, record which live targets read each
 * control that is down; a held control is suppressed only when that set changed. A `below: "pass"`
 * prompt that claims Space therefore suppresses Space (it now drives `accept`, not `jump`) while
 * W and the left stick keep driving `move` (§18.10).
 *
 * Runs on push, release and Binding changes only (it allocates); never per Frame.
 *
 * Internal module.
 *
 * @module
 */

import type { DeviceState } from "../input_runtime_devices.ts";
import type { ActionSlot, AxisSlot } from "../input_slots.ts";

/** Held control id -> the names of the live targets it drives, sorted and joined. */
export type HeldReaders = ReadonlyMap<string, string>;

/** The live targets of every control that is down now (buttons, and off-centre vector controls). */
export function heldReaders(
  actions: readonly ActionSlot[],
  axes: readonly AxisSlot[],
  devices: DeviceState,
): HeldReaders {
  const readers = new Map<string, string[]>();
  const add = (id: string, target: string): void => {
    const list = readers.get(id);
    if (list === undefined) readers.set(id, [target]);
    else if (!list.includes(target)) list.push(target);
  };
  for (const action of actions) {
    if (!action.live) continue;
    for (const button of action.buttons) if (button.down) add(button.id, action.name);
  }
  for (const axis of axes) {
    if (!axis.live) continue;
    for (const source of axis.sources) {
      if (source.kind === "keys2d" || source.kind === "keys1d") {
        const keys = source.kind === "keys2d"
          ? [source.up, source.down, source.left, source.right]
          : [source.negative, source.positive];
        keys.forEach((key, i) => {
          if (key.down && !source.claimed[i]) add(key.id, axis.name);
        });
      } else if (
        source.kind === "vector" && !source.claimedWhole && isOffCentre(devices, source.index)
      ) {
        add(source.id, axis.name);
      }
    }
  }
  const joined = new Map<string, string>();
  for (const [id, list] of readers) joined.set(id, list.sort().join(" "));
  return joined;
}

/**
 * Suppress every held control whose live targets differ between `before` and `after` (rule 4):
 * buttons until their next up transition, vector controls until they report (0, 0). The caller
 * refreshes the Actions.
 */
export function suppressChangedHeld(
  devices: DeviceState,
  before: HeldReaders,
  after: HeldReaders,
): void {
  for (const slot of devices.buttonList) {
    if (slot.down && before.get(slot.id) !== after.get(slot.id)) slot.suppressed = true;
  }
  for (const [id, index] of devices.vectors) {
    if (!isOffCentre(devices, index) || before.get(id) === after.get(id)) continue;
    devices.vectorSuppressed[index >> 1] = 1;
    devices.analog[index] = 0;
    devices.analog[index + 1] = 0;
  }
}

function isOffCentre(devices: DeviceState, index: number): boolean {
  return devices.analog[index] !== 0 || devices.analog[index + 1] !== 0;
}
