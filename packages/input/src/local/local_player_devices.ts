/**
 * Small helpers of the Local Player driver: frozen copies of {@link LocalPlayerDevice} values (the
 * Player views are frozen and replaced, never mutated) and the keyboard join rules of §4.1.
 *
 * @module
 */

import type { InputRuntime } from "../input_runtime.ts";
import { type DeviceAssignment, KEYBOARD_RIGHT_PRESET } from "./device_assignment.ts";
import type { LocalPlayerDevice } from "./local_player_types.ts";

/** The key that joins a right-hand keyboard Player (§4.1 rule 3). */
export const KEYBOARD_SPLIT_KEY = "Enter";

/** A frozen copy of `device` with only its own members (`pad`, `preset`). */
export function freezeDevice(device: LocalPlayerDevice): LocalPlayerDevice {
  switch (device.kind) {
    case "gamepad":
      return Object.freeze({ kind: "gamepad", pad: device.pad });
    case "keyboard":
      return device.preset === undefined
        ? Object.freeze({ kind: "keyboard" })
        : Object.freeze({ kind: "keyboard", preset: device.preset });
    default:
      return Object.freeze({ kind: device.kind });
  }
}

/** What {@link joinKeyDevice} reads. */
export interface JoinKeyContext {
  readonly assignment: DeviceAssignment;
  /** Slot 0's Input: its Active Device and its `menuConfirm` Bindings. */
  readonly slot0: InputRuntime;
  readonly keyboardSplit: boolean;
}

/**
 * The device a key down joins, or null (§4.1):
 *
 * 2. nobody holds the keyboard (slot 0 while `any` holds it when its Active Device is
 *    `keyboardMouse` or nothing was used yet) and `code` is bound to `menuConfirm` →
 *    `{ kind: "keyboard" }`;
 * 3. with `keyboardSplit`, exactly one slot holds `{ kind: "keyboard" }` without a preset and
 *    `code` is Enter → `{ kind: "keyboard", preset: "keyboardRightHand" }`.
 */
export function joinKeyDevice(code: string, context: JoinKeyContext): LocalPlayerDevice | null {
  const { assignment, slot0 } = context;
  const holders = assignment.keyboardHolderCount();
  if (holders === 0 && !assignment.slot0ClaimsKeyboard(slot0.device)) {
    return isMenuConfirmKey(slot0, code) ? Object.freeze({ kind: "keyboard" }) : null;
  }
  const splits = context.keyboardSplit && code === KEYBOARD_SPLIT_KEY && holders === 1 &&
    assignment.wholeKeyboardSlot() >= 0;
  return splits ? Object.freeze({ kind: "keyboard", preset: KEYBOARD_RIGHT_PRESET }) : null;
}

/** True when `code` is one of slot 0's `menuConfirm` Bindings. */
function isMenuConfirmKey(slot0: InputRuntime, code: string): boolean {
  const bindings = slot0.bindings;
  if (!bindings.targets.includes("menuConfirm")) return false;
  return bindings.of("menuConfirm").some((binding) => binding === code);
}
