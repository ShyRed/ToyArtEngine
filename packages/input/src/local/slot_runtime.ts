/**
 * One extra Local Player's Input (M20 §3.2): an {@link InputRuntime} built from slot 0's resolved
 * options, the device adapters of its {@link LocalPlayerDevice} (a gamepad adapter that reads only
 * the pads the assignment gives this slot, the keyboard, the mouse for the whole keyboard) and its
 * keyboard-half Binding Preset. Slot 0 is the `input` Resource and never a SlotRuntime.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { DeviceTargets } from "../devices/device_targets.ts";
import { attachGamepads, GAMEPAD_BUTTONS } from "../devices/gamepad.ts";
import { attachKeyboard } from "../devices/keyboard.ts";
import { attachMouse } from "../devices/mouse.ts";
import { InputRuntime } from "../input_runtime.ts";
import type { DeviceAssignment } from "./device_assignment.ts";
import type { LocalPlayerDevice, LocalPlayerSlot } from "./local_player_types.ts";

/** The device sources a slot may attach to (`LocalPlayerDriverOptions.devices`). */
export type SlotDeviceSources = Partial<
  Pick<DeviceTargets, "keyboard" | "pointer" | "getGamepads" | "keyboardScope">
>;

/** The Input of one extra Local Player and the adapters feeding it. */
export class SlotRuntime {
  /** The slot (1–3). */
  readonly slot: LocalPlayerSlot;
  /** This Player's Input. */
  readonly input: InputRuntime;
  readonly #assignment: DeviceAssignment;
  readonly #sources: SlotDeviceSources;
  #detachers: (() => void)[] = [];

  /** Builds the Input from slot 0's resolved options; attaches nothing yet. */
  constructor(
    world: World,
    slot: LocalPlayerSlot,
    slot0: InputRuntime,
    assignment: DeviceAssignment,
    sources: SlotDeviceSources,
  ) {
    this.slot = slot;
    this.input = new InputRuntime(world, slot0.options, world.resource("time"));
    this.#assignment = assignment;
    this.#sources = sources;
  }

  /**
   * Attaches the adapters of `device` (detaching the previous ones) and applies its keyboard-half
   * preset. Sources missing from the driver options attach nothing (headless).
   */
  attach(device: LocalPlayerDevice): void {
    this.detach();
    const input = this.input;
    const sources = this.#sources;
    const slot = this.slot;
    if (device.kind === "gamepad" && sources.getGamepads !== undefined) {
      const assignment = this.#assignment;
      this.#detachers.push(attachGamepads(input, sources.getGamepads, {
        deadzone: input.options.deadzone,
        acceptPad: (index) => assignment.readsPad(slot, index),
      }));
    }
    if (device.kind === "keyboard") {
      if (device.preset !== undefined) input.bindings.applyPreset(device.preset);
      if (sources.keyboard !== undefined) {
        this.#detachers.push(attachKeyboard(input, sources.keyboard, {
          scope: sources.keyboardScope,
        }));
      }
      if (device.preset === undefined && sources.pointer !== undefined) {
        this.#detachers.push(attachMouse(input, sources.pointer, {
          pointerLock: input.options.pointerLock,
        }));
      }
    }
  }

  /** Detaches every adapter (their controls go up). */
  detach(): void {
    const detachers = this.#detachers;
    this.#detachers = [];
    for (let i = detachers.length - 1; i >= 0; i--) detachers[i]();
  }

  /**
   * Suppresses the gamepad button that joined or restored this Player (index in the standard
   * mapping) until it is released: it never produces a `pressed` edge in this Input (§4.1).
   */
  suppressJoinButton(button: number): void {
    suppressButton(this.input, GAMEPAD_BUTTONS[button]);
  }
}

/** Marks `id` down and suppressed in `input` until its next up, without an edge in either view. */
export function suppressButton(input: InputRuntime, id: string | undefined): void {
  if (id !== undefined) input.suppressPress(id);
}
