/**
 * Device assignment (M20 §3.3): which Local Player owns which device. Each slot holds one
 * {@link LocalPlayerDevice} (or nothing while unjoined) and a lost flag. Ownership is exclusive
 * while two or more Players are joined: a pad index belongs to one slot (also while that slot is
 * `deviceLost`, until it is restored with another pad or leaves), the whole keyboard to one slot or
 * each keyboard half (a Binding Preset) to one slot, touch to slot 0 only.
 *
 * Slot 0 alone reads `{ kind: "any" }`. While it is `any`, its Active Device decides what counts as
 * slot 0's for join detection (§4.1): its last used pad when the Active Device is `gamepad`, the
 * keyboard when it is `keyboardMouse`, and every device before it used any (implementation note).
 *
 * Every query here is allocation-free; it runs per pad per Frame.
 *
 * @module
 */

import type { InputDevice } from "../input_state.ts";
import {
  LOCAL_PLAYER_MAX,
  type LocalPlayerDevice,
  type LocalPlayerSlot,
} from "./local_player_types.ts";

/** The Binding Preset of the left keyboard half (keyboard split, §3.2). */
export const KEYBOARD_LEFT_PRESET = "keyboardLeftHand";
/** The Binding Preset of the right keyboard half (keyboard split, §3.2). */
export const KEYBOARD_RIGHT_PRESET = "keyboardRightHand";

/** Shared frozen device values (the Player views are frozen too). */
export const ANY_DEVICE: LocalPlayerDevice = /* @__PURE__ */ Object.freeze({ kind: "any" });

/** The devices of slots 0–3 and whether each is lost. */
export class DeviceAssignment {
  readonly #devices: (LocalPlayerDevice | null)[] = new Array(LOCAL_PLAYER_MAX).fill(null);
  readonly #lost: boolean[] = new Array(LOCAL_PLAYER_MAX).fill(false);

  constructor() {
    this.#devices[0] = ANY_DEVICE;
  }

  /** The device of `slot`, or null when it has not joined. */
  device(slot: number): LocalPlayerDevice | null {
    return this.#devices[slot] ?? null;
  }

  /** True while `slot` is `deviceLost`. */
  isLost(slot: number): boolean {
    return this.#lost[slot] === true;
  }

  /** Assigns `device` to `slot` (joins, pinning, restores, presets); clears the lost flag. */
  set(slot: LocalPlayerSlot, device: LocalPlayerDevice): void {
    this.#devices[slot] = device;
    this.#lost[slot] = false;
  }

  /** Frees every device of `slot` (leave). */
  clear(slot: LocalPlayerSlot): void {
    this.#devices[slot] = null;
    this.#lost[slot] = false;
  }

  /** Marks `slot` lost: its pad stays owned, its adapters read nothing. */
  setLost(slot: LocalPlayerSlot): void {
    this.#lost[slot] = true;
  }

  /** Joined slots. */
  get count(): number {
    let count = 0;
    for (let slot = 0; slot < LOCAL_PLAYER_MAX; slot++) if (this.#devices[slot] !== null) count++;
    return count;
  }

  /** The lowest lost slot, or -1. */
  lowestLostSlot(): number {
    for (let slot = 0; slot < LOCAL_PLAYER_MAX; slot++) if (this.#lost[slot]) return slot;
    return -1;
  }

  /** The slot owning the pad at `index` (active or lost), or -1. */
  padOwner(index: number): number {
    for (let slot = 0; slot < LOCAL_PLAYER_MAX; slot++) {
      const device = this.#devices[slot];
      if (device !== null && device.kind === "gamepad" && device.pad === index) return slot;
    }
    return -1;
  }

  /** Whether `slot`'s own gamepad adapter reads the pad at `index` (its pad, while not lost). */
  readsPad(slot: number, index: number): boolean {
    const device = this.#devices[slot];
    return device !== null && device.kind === "gamepad" && device.pad === index &&
      !this.#lost[slot];
  }

  /** The slots holding a keyboard device (whole or half), as a count. */
  keyboardHolderCount(): number {
    let count = 0;
    for (let slot = 0; slot < LOCAL_PLAYER_MAX; slot++) {
      if (this.#devices[slot]?.kind === "keyboard") count++;
    }
    return count;
  }

  /** The lowest slot holding the whole keyboard (no preset), or -1. */
  wholeKeyboardSlot(): number {
    for (let slot = 0; slot < LOCAL_PLAYER_MAX; slot++) {
      const device = this.#devices[slot];
      if (device !== null && device.kind === "keyboard" && device.preset === undefined) return slot;
    }
    return -1;
  }

  /**
   * Why `device` cannot join `slot` (already checked free), or null. `slot0Device` is what slot 0
   * holds once the new Player joins: its device, or the device it is pinned to when it is `any`
   * ({@link DeviceAssignment.pinnedDevice}). `keyboardSplit` allows a right keyboard half next to
   * a whole keyboard (the driver then halves the holder).
   */
  refusal(
    device: LocalPlayerDevice,
    slot: number,
    slot0Device: LocalPlayerDevice,
    keyboardSplit: boolean,
  ): string | null {
    switch (device.kind) {
      case "any":
        return "`any` is slot 0's device while it plays alone";
      case "touch":
        return "touch controls belong to slot 0";
      case "none":
        return null;
      case "gamepad": {
        if (!Number.isSafeInteger(device.pad) || device.pad < 0) {
          return `gamepad index ${String(device.pad)} is not a getGamepads() index`;
        }
        for (let other = 0; other < LOCAL_PLAYER_MAX; other++) {
          const held = other === 0 ? slot0Device : this.#devices[other];
          if (other !== slot && held?.kind === "gamepad" && held.pad === device.pad) {
            return `gamepad ${device.pad} belongs to Player ${other + 1}`;
          }
        }
        return null;
      }
      case "keyboard":
        return this.#keyboardRefusal(device.preset, slot, slot0Device, keyboardSplit);
    }
  }

  /** While slot 0 is `any`: whether the pad at `index` counts as slot 0's (§4.1 rule 1). */
  slot0ClaimsPad(index: number, slot0Active: InputDevice, slot0Pad: number): boolean {
    if (this.#devices[0]?.kind !== "any") return false;
    if (slot0Active === "none") return true;
    return slot0Active === "gamepad" && slot0Pad === index;
  }

  /** While slot 0 is `any`: whether the keyboard counts as slot 0's (§4.1 rule 2). */
  slot0ClaimsKeyboard(slot0Active: InputDevice): boolean {
    if (this.#devices[0]?.kind !== "any") return false;
    return slot0Active === "none" || slot0Active === "keyboardMouse";
  }

  /**
   * Slot 0's device when a second Player joins (§3.3 pinning), from its Active Device and last
   * used pad: its pad for `gamepad`, touch for `touch`, else the keyboard.
   */
  static pinnedDevice(slot0Active: InputDevice, slot0Pad: number): LocalPlayerDevice {
    if (slot0Active === "gamepad" && slot0Pad >= 0) {
      return Object.freeze({ kind: "gamepad", pad: slot0Pad });
    }
    if (slot0Active === "touch") return Object.freeze({ kind: "touch" });
    return Object.freeze({ kind: "keyboard" });
  }

  #keyboardRefusal(
    preset: string | undefined,
    slot: number,
    slot0Device: LocalPlayerDevice,
    keyboardSplit: boolean,
  ): string | null {
    for (let other = 0; other < LOCAL_PLAYER_MAX; other++) {
      const device = other === 0 ? slot0Device : this.#devices[other];
      if (other === slot || device === null || device.kind !== "keyboard") continue;
      const owner = `Player ${other + 1}`;
      if (preset === undefined) return `the keyboard belongs to ${owner}`;
      if (device.preset === preset) return `the ${preset} keyboard half belongs to ${owner}`;
      // A half next to the whole keyboard is the keyboard split (the driver halves the holder).
      if (device.preset === undefined && (!keyboardSplit || preset !== KEYBOARD_RIGHT_PRESET)) {
        return keyboardSplit
          ? `the keyboard belongs to ${owner} (only ${KEYBOARD_RIGHT_PRESET} splits it)`
          : `the keyboard belongs to ${owner} (keyboardSplit is off)`;
      }
    }
    return null;
  }
}
