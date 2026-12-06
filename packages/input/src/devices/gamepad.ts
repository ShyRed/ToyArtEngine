/**
 * Gamepad adapter (INP-02): polls up to 4 standard-mapping pads through DeviceTargets.getGamepads,
 * radial deadzone.
 *
 * Since M05 (contract §8.6) the D-pad arms (`Gamepad.DPadUp` ... , indices 12–15, still feeding the
 * `Gamepad.DPad` vector) and the four half-axes of the left stick (`Gamepad.LeftStickUp` ...) are
 * button controls too, so menu Actions can bind them: a half-axis presses at
 * {@link STICK_BUTTON_PRESS} on the deadzoned stick and releases below {@link STICK_BUTTON_RELEASE}
 * (hysteresis, so a stick resting near the threshold does not chatter). While `captureNext` waits,
 * the first press edge of the poll goes to the capture.
 *
 * Pads are polled at the start of every `input.poll` (the Gamepad API has no button events), so
 * hot-plugging needs no listener. Several pads combine like several Bindings: a button is down when
 * any pad holds it, and for each stick (and the D-pad) the largest magnitude wins. Pads whose
 * `mapping` is not `"standard"` are skipped (their button indices mean nothing), with one info log.
 * {@link GamepadAdapterOptions.acceptPad} narrows which pads are read at all (all by default); it is
 * the seam for one adapter per Player in local co-op (M20), where each Player reads only their pads.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";
import { getLogger } from "@toyart/core";
import type { InputRuntime } from "../input_runtime.ts";
import type { DeviceTargets } from "./device_targets.ts";

/** At most this many connected pads are read per poll. */
export const MAX_GAMEPADS = 4;
/** Standard-mapping button index -> button id (indices 0..15). */
export const GAMEPAD_BUTTONS: readonly string[] = [
  "Gamepad.South",
  "Gamepad.East",
  "Gamepad.West",
  "Gamepad.North",
  "Gamepad.L1",
  "Gamepad.R1",
  "Gamepad.L2",
  "Gamepad.R2",
  "Gamepad.Select",
  "Gamepad.Start",
  "Gamepad.LeftStickPress",
  "Gamepad.RightStickPress",
  "Gamepad.DPadUp",
  "Gamepad.DPadDown",
  "Gamepad.DPadLeft",
  "Gamepad.DPadRight",
];
/** The left stick's half-axes as button controls: up, down, left, right. */
export const STICK_BUTTONS: readonly string[] = [
  "Gamepad.LeftStickUp",
  "Gamepad.LeftStickDown",
  "Gamepad.LeftStickLeft",
  "Gamepad.LeftStickRight",
];
/** A left-stick half-axis button presses at this deflection (after the deadzone; TUNED). */
export const STICK_BUTTON_PRESS = 0.5;
/** ... and releases below this one (TUNED). */
export const STICK_BUTTON_RELEASE = 0.35;
/** Triggers count as pressed from this analog value on. */
export const TRIGGER_THRESHOLD = 0.5;
const L2 = 6;
const R2 = 7;
const DPAD_UP = 12;
const DPAD_DOWN = 13;
const DPAD_LEFT = 14;
const DPAD_RIGHT = 15;

/** Gamepad adapter options (from the resolved InputOptions). */
export interface GamepadAdapterOptions {
  readonly deadzone: number;
  /**
   * Called with the pad's index in `getGamepads()` when a pad starts being used (a button goes
   * down or a stick or the D-pad leaves rest). Haptics play on the last pad reported here.
   */
  readonly onPadUsed?: (index: number) => void;
  /**
   * Whether to read the pad at this index in `getGamepads()`. Rejected pads are skipped before
   * anything else (they do not count towards {@link MAX_GAMEPADS} and never reach `onPadUsed`).
   * Default: every pad.
   */
  readonly acceptPad?: (index: number) => boolean;
}

/**
 * Register a poller that reads `getGamepads()` every `input.poll` and reports buttons, sticks and
 * the D-pad to `input`. Returns the detach function (which also releases everything it reported).
 */
export function attachGamepads(
  input: InputRuntime,
  getGamepads: DeviceTargets["getGamepads"],
  options: GamepadAdapterOptions,
): () => void {
  const down: boolean[] = GAMEPAD_BUTTONS.map(() => false);
  const wasDown: boolean[] = GAMEPAD_BUTTONS.map(() => false);
  const values: number[] = GAMEPAD_BUTTONS.map(() => 0);
  const stickDown: boolean[] = STICK_BUTTONS.map(() => false);
  const left: Vec2 = { x: 0, y: 0 };
  const right: Vec2 = { x: 0, y: 0 };
  const dpad: Vec2 = { x: 0, y: 0 };
  const scratch: Vec2 = { x: 0, y: 0 };
  // The deadzone travels in a typed array: a fractional number passed as a call argument is
  // boxed into a fresh heap number on every call that V8 does not inline (PERF-05).
  const deadzone = new Float64Array([options.deadzone]);
  let sticksActive = false;
  /** Per getGamepads() index: the pad had input at the previous poll. */
  const padActive: boolean[] = [];
  let loggedNonStandard = false;
  // Track every pad control from the start, bound or not, so a control held while routing changes
  // is suppressed even when a later rebind is the first Binding to read it (§8.3 rule 4).
  for (const id of GAMEPAD_BUTTONS) input.trackButton(id);
  for (const id of STICK_BUTTONS) input.trackButton(id);

  const keepLarger = (target: Vec2, candidate: Vec2): void => {
    const current = target.x * target.x + target.y * target.y;
    if (candidate.x * candidate.x + candidate.y * candidate.y > current) {
      target.x = candidate.x;
      target.y = candidate.y;
    }
  };

  const poll = (): void => {
    for (let b = 0; b < down.length; b++) {
      down[b] = false;
      values[b] = 0;
    }
    left.x =
      left.y =
      right.x =
      right.y =
      dpad.x =
      dpad.y =
        0;

    const pads = getGamepads();
    let used = 0;
    for (let p = 0; p < pads.length && used < MAX_GAMEPADS; p++) {
      const pad = pads[p];
      if (pad === null || pad === undefined || !pad.connected) continue;
      if (options.acceptPad !== undefined && !options.acceptPad(p)) continue;
      if (pad.mapping !== "standard") {
        if (!loggedNonStandard) {
          loggedNonStandard = true;
          getLogger("input").info(
            "Skipping a gamepad without the standard mapping (its buttons cannot be named).",
            { mapping: pad.mapping },
          );
        }
        continue;
      }
      used += 1;
      let padHasInput = false;
      for (let b = 0; b < down.length; b++) {
        const button = pad.buttons[b];
        if (button === undefined) continue;
        const isTrigger = b === L2 || b === R2;
        const pressed = isTrigger ? button.value >= TRIGGER_THRESHOLD : button.pressed;
        const value = isTrigger ? button.value : (pressed ? 1 : 0);
        if (pressed) {
          down[b] = true;
          padHasInput = true;
        }
        if (value > values[b]) values[b] = value;
      }
      // A stick outside the deadzone deadzones to a non-zero vector (that is "in use").
      let sticksMoved = readStick(pad.axes, 0, deadzone, scratch);
      keepLarger(left, scratch);
      sticksMoved = readStick(pad.axes, 2, deadzone, scratch) || sticksMoved;
      keepLarger(right, scratch);
      const dx = (isPressed(pad.buttons, DPAD_RIGHT) ? 1 : 0) -
        (isPressed(pad.buttons, DPAD_LEFT) ? 1 : 0);
      const dy = (isPressed(pad.buttons, DPAD_UP) ? 1 : 0) -
        (isPressed(pad.buttons, DPAD_DOWN) ? 1 : 0);
      const scale = dx !== 0 && dy !== 0 ? Math.SQRT1_2 : 1;
      scratch.x = dx * scale;
      scratch.y = dy * scale;
      keepLarger(dpad, scratch);
      if (dx !== 0 || dy !== 0 || sticksMoved) padHasInput = true;
      if (padHasInput && padActive[p] !== true) options.onPadUsed?.(p);
      padActive[p] = padHasInput;
    }

    let activity = false;
    let firstPress: string | null = null;
    for (let b = 0; b < down.length; b++) {
      if (down[b] && !wasDown[b]) {
        activity = true;
        if (firstPress === null) firstPress = GAMEPAD_BUTTONS[b];
      }
      wasDown[b] = down[b];
      input.setButton(GAMEPAD_BUTTONS[b], down[b], values[b]);
    }
    for (let i = 0; i < STICK_BUTTONS.length; i++) {
      const deflection = i === 0 ? left.y : i === 1 ? -left.y : i === 2 ? -left.x : left.x;
      const pressed = stickDown[i]
        ? deflection >= STICK_BUTTON_RELEASE
        : deflection >= STICK_BUTTON_PRESS;
      if (pressed && !stickDown[i] && firstPress === null) firstPress = STICK_BUTTONS[i];
      stickDown[i] = pressed;
      input.setButton(STICK_BUTTONS[i], pressed);
    }
    const active = left.x !== 0 || left.y !== 0 || right.x !== 0 || right.y !== 0 ||
      dpad.x !== 0 || dpad.y !== 0;
    if (active && !sticksActive) activity = true;
    sticksActive = active;
    input.setVector("Gamepad.LeftStick", left.x, left.y);
    input.setVector("Gamepad.RightStick", right.x, right.y);
    input.setVector("Gamepad.DPad", dpad.x, dpad.y);
    if (activity) input.noteDevice("gamepad");
    // After every control of this poll is reported, so a capture that ends here (and releases
    // `blocked`) suppresses all of them.
    if (firstPress !== null) input.capture?.gamepadButton(firstPress);
  };

  const removePoller = input.addPoller(poll);
  return () => {
    removePoller();
    for (let b = 0; b < down.length; b++) input.setButton(GAMEPAD_BUTTONS[b], false);
    for (let i = 0; i < STICK_BUTTONS.length; i++) input.setButton(STICK_BUTTONS[i], false);
    input.setVector("Gamepad.LeftStick", 0, 0);
    input.setVector("Gamepad.RightStick", 0, 0);
    input.setVector("Gamepad.DPad", 0, 0);
  };
}

/**
 * Writes the deadzoned stick at `axes[index]`, `axes[index + 1]` into `out` (y+ = up; the Gamepad
 * API's y+ is down) with the radial rule of `applyRadialDeadzone`, and returns true when it
 * is outside the deadzone. The math is repeated here rather than called, so no fractional number
 * crosses a call boundary on the per-pad hot path (PERF-05).
 */
function readStick(
  axes: readonly number[],
  index: number,
  deadzone: Float64Array,
  out: Vec2,
): boolean {
  const x = axis(axes, index);
  const y = 0 - axis(axes, index + 1);
  const zone = deadzone[0];
  const length = Math.hypot(x, y);
  if (!(length > zone) || length === 0) {
    out.x = 0;
    out.y = 0;
    return false;
  }
  const scale = Math.min(1, (length - zone) / (1 - zone)) / length;
  out.x = x * scale;
  out.y = y * scale;
  return true;
}

function axis(axes: readonly number[], index: number): number {
  const value = axes[index];
  return Number.isFinite(value) ? value : 0;
}

function isPressed(
  buttons: readonly { readonly pressed: boolean }[],
  index: number,
): boolean {
  return buttons[index]?.pressed === true;
}
