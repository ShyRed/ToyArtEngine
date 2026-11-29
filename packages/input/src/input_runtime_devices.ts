/**
 * The device-facing half of the `input` Resource: raw control state (buttons, analog values,
 * suppression, the Active Device, gamepad pollers) and the functions adapters reach through
 * {@link InputRuntime}'s methods (`setButton`, `setVector`, `addDelta2d`, ...). Split from
 * `input_state.ts` (M05 contract §2): every function here works on one {@link DeviceState}, which
 * the runtime owns.
 *
 * Suppression (M05 §8.3 rule 4): a button that is down when routing changes is `suppressed` until
 * its next up transition; a stick that is off-centre reads 0 until it is back inside the deadzone
 * (the adapter reports exactly 0 there).
 *
 * Internal module (not exported from mod.ts). Every function on a hot path allocates nothing.
 *
 * @module
 */

import type { Binding } from "./bindings.ts";
import type { Delta1dControl, Delta2dControl, InputDevice, VectorControl } from "./input_state.ts";
import {
  type AxisSource,
  type ButtonSlot,
  FRAME_X,
  FRAME_Y,
  TICK_X,
  TICK_Y,
} from "./input_slots.ts";

const VECTOR_CONTROLS: readonly VectorControl[] = [
  "Gamepad.LeftStick",
  "Gamepad.RightStick",
  "Gamepad.DPad",
  "Touch.Stick",
];
const DELTA_CONTROLS: readonly (Delta2dControl | Delta1dControl)[] = [
  "Mouse.Delta",
  "Touch.Drag",
  "Mouse.Wheel",
  "Touch.Pinch",
];
/** The keys of the two string composites: up, down, left, right. */
export const KEY_COMPOSITES: Readonly<Record<string, readonly [string, string, string, string]>> = {
  "WASD": ["KeyW", "KeyS", "KeyA", "KeyD"],
  "Arrows": ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
};

/** Raw control state of one runtime: what device adapters write and the views read. */
export interface DeviceState {
  /** Button slots by control id (a KeyCode, "Mouse.Left", "Gamepad.South", ...). */
  readonly buttons: Map<string, ButtonSlot>;
  /** The same slots in creation order (iteration without allocation). */
  readonly buttonList: ButtonSlot[];
  /** Analog values: 2 entries per vector control, then 4 per delta control (input_slots.ts). */
  readonly analog: Float64Array;
  /** Per vector control (by `analog` index / 2): 1 while suppressed. */
  readonly vectorSuppressed: Uint8Array;
  /** Control id -> its index in `analog`. */
  readonly vectors: Map<string, number>;
  readonly deltas: Map<string, number>;
  /** Index of the first delta entry in `analog`. */
  readonly deltaStart: number;
  /** Run at the start of every `input.poll` (gamepads). */
  readonly pollers: (() => void)[];
  /** Device the Player used last (Frame-current). */
  device: InputDevice;
}

/** A fresh device state with every vector and delta control addressed and zeroed. */
export function createDeviceState(): DeviceState {
  const deltaStart = VECTOR_CONTROLS.length * 2;
  const state: DeviceState = {
    buttons: new Map(),
    buttonList: [],
    analog: new Float64Array(deltaStart + DELTA_CONTROLS.length * 4),
    vectorSuppressed: new Uint8Array(VECTOR_CONTROLS.length),
    vectors: new Map(),
    deltas: new Map(),
    deltaStart,
    pollers: [],
    device: "none",
  };
  VECTOR_CONTROLS.forEach((id, i) => state.vectors.set(id, i * 2));
  DELTA_CONTROLS.forEach((id, i) => state.deltas.set(id, deltaStart + i * 4));
  return state;
}

/** The slot of a button id, created (up, value 0, unrouted) on first use. */
export function buttonSlot(state: DeviceState, id: string): ButtonSlot {
  let slot = state.buttons.get(id);
  if (slot === undefined) {
    slot = { id, down: false, value: 0, suppressed: false, claimedBy: [], routed: false };
    state.buttons.set(id, slot);
    state.buttonList.push(slot);
  }
  return slot;
}

/** An Axis Binding compiled against the slots it reads (composites resolve to button slots). */
export function compileAxisSource(state: DeviceState, binding: Binding): AxisSource {
  if (typeof binding === "object") {
    if (binding.composite === "2d") {
      return {
        kind: "keys2d",
        up: buttonSlot(state, binding.up),
        down: buttonSlot(state, binding.down),
        left: buttonSlot(state, binding.left),
        right: buttonSlot(state, binding.right),
        claimed: [false, false, false, false],
      };
    }
    return {
      kind: "keys1d",
      negative: buttonSlot(state, binding.negative),
      positive: buttonSlot(state, binding.positive),
      claimed: [false, false],
    };
  }
  const keys = KEY_COMPOSITES[binding];
  if (keys !== undefined) {
    return {
      kind: "keys2d",
      up: buttonSlot(state, keys[0]),
      down: buttonSlot(state, keys[1]),
      left: buttonSlot(state, keys[2]),
      right: buttonSlot(state, keys[3]),
      claimed: [false, false, false, false],
    };
  }
  const vector = state.vectors.get(binding);
  if (vector !== undefined) {
    return { kind: "vector", id: binding, index: vector, claimedWhole: false };
  }
  const delta = state.deltas.get(binding)!;
  const is1d = binding === "Mouse.Wheel" || binding === "Touch.Pinch";
  return is1d
    ? { kind: "delta1d", id: binding, index: delta, claimedWhole: false }
    : { kind: "delta2d", id: binding, index: delta, claimedWhole: false };
}

/** Zero the Frame accumulators of every relative control (end of `input.poll`). */
export function clearFrameDeltas(state: DeviceState): void {
  const analog = state.analog;
  for (let i = state.deltaStart; i < analog.length; i += 4) {
    analog[i + FRAME_X] = 0;
    analog[i + FRAME_Y] = 0;
  }
}

/** Zero the Tick accumulators of every relative control (end of `input.latch`). */
export function clearTickDeltas(state: DeviceState): void {
  const analog = state.analog;
  for (let i = state.deltaStart; i < analog.length; i += 4) {
    analog[i + TICK_X] = 0;
    analog[i + TICK_Y] = 0;
  }
}

/** Zero both accumulators of one relative control (an Axis becoming live drains, never carries). */
export function drainDelta(state: DeviceState, index: number): void {
  state.analog.fill(0, index, index + 4);
}

/** Run every registered poller (gamepads), in registration order. */
export function runPollers(state: DeviceState): void {
  const pollers = state.pollers;
  for (let i = 0; i < pollers.length; i++) pollers[i]();
}

/** True when some Binding reads this button id. */
export function hasButton(state: DeviceState, id: string): boolean {
  return state.buttons.has(id);
}

/** True when a live target reads this button id after the context claims. */
export function isRouted(state: DeviceState, id: string): boolean {
  return state.buttons.get(id)?.routed ?? false;
}

/**
 * Report a button's state. Unbound ids are ignored. Returns the slot when its down state changed
 * (the runtime then refreshes the Actions that claim it), else null. An up transition clears the
 * slot's suppression.
 */
export function setButtonState(
  state: DeviceState,
  id: string,
  down: boolean,
  value: number,
): ButtonSlot | null {
  const slot = state.buttons.get(id);
  if (slot === undefined) return null;
  slot.value = value;
  if (slot.down === down) return null;
  slot.down = down;
  if (!down) slot.suppressed = false;
  return slot;
}

/** True while the button is reported down by its device (suppressed or not). */
export function isButtonDown(state: DeviceState, id: string): boolean {
  return state.buttons.get(id)?.down ?? false;
}

/**
 * Report a continuous 2D control (already deadzoned and clamped by the adapter). A suppressed
 * control reads 0 until the adapter reports exactly (0, 0) (back inside the deadzone).
 */
export function setVector(state: DeviceState, id: VectorControl, x: number, y: number): void {
  const index = state.vectors.get(id)!;
  const slot = index >> 1;
  if (state.vectorSuppressed[slot] === 1) {
    if (x !== 0 || y !== 0) return;
    state.vectorSuppressed[slot] = 0;
  }
  state.analog[index] = x;
  state.analog[index + 1] = y;
}

/** Add a relative 2D movement (pixels, y+ = up) to both views' accumulators. */
export function addDelta2d(state: DeviceState, id: Delta2dControl, dx: number, dy: number): void {
  const index = state.deltas.get(id)!;
  const analog = state.analog;
  analog[index + FRAME_X] += dx;
  analog[index + FRAME_Y] += dy;
  analog[index + TICK_X] += dx;
  analog[index + TICK_Y] += dy;
}

/** Add a relative 1D movement (positive = up / zoom in) to both views' accumulators. */
export function addDelta1d(state: DeviceState, id: Delta1dControl, delta: number): void {
  const index = state.deltas.get(id)!;
  state.analog[index + FRAME_X] += delta;
  state.analog[index + TICK_X] += delta;
}

/** Zero every continuous (vector) control and clear its suppression; relative accumulators are left to the views. */
export function zeroVectors(state: DeviceState): void {
  state.analog.fill(0, 0, state.deltaStart);
  state.vectorSuppressed.fill(0);
}

/** Which controls a suppression covers. */
export type SuppressionScope = "all" | "gamepadAndTouch";

function inScope(id: string, scope: SuppressionScope): boolean {
  return scope === "all" || id.startsWith("Gamepad.") || id.startsWith("Touch.");
}

/**
 * Mark every control in `scope` that is down now as suppressed (§8.3 rule 4): buttons until their
 * next up transition, off-centre sticks until they report (0, 0). The caller refreshes the Actions.
 */
export function suppressHeld(state: DeviceState, scope: SuppressionScope): void {
  const buttons = state.buttonList;
  for (let i = 0; i < buttons.length; i++) {
    const slot = buttons[i];
    if (slot.down && inScope(slot.id, scope)) slot.suppressed = true;
  }
  for (const [id, index] of state.vectors) {
    if (!inScope(id, scope)) continue;
    if (state.analog[index] === 0 && state.analog[index + 1] === 0) continue;
    state.vectorSuppressed[index >> 1] = 1;
    state.analog[index] = 0;
    state.analog[index + 1] = 0;
  }
}

/** Register `poll` to run at the start of every `input.poll`. Returns the remover. */
export function addPoller(state: DeviceState, poll: () => void): () => void {
  state.pollers.push(poll);
  return () => {
    const index = state.pollers.indexOf(poll);
    if (index >= 0) state.pollers.splice(index, 1);
  };
}
