/**
 * The internal slot model behind the `input` Resource: raw control state (buttons, analog values),
 * one slot per Action and Axis with a Frame view and a Tick view, and the pure functions that
 * advance a view. `input_state.ts` owns the slots; the recorder, the replayer and the Action timing
 * read and write the Tick views through these types.
 *
 * Internal module (not exported from mod.ts).
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";

/** Raw state of one button-like control (key, mouse button, gamepad button, touch button). */
export interface ButtonSlot {
  readonly id: string;
  down: boolean;
  /** 0..1; digital controls use 0 or 1, triggers their analog value. */
  value: number;
  /** Actions bound to this control (their held state is recomputed when it changes). */
  readonly actions: ActionSlot[];
}

/** One view (Frame or Tick) of an Action. */
export interface ActionView {
  held: boolean;
  pressed: boolean;
  released: boolean;
  value: number;
  /** An injection (or a replay) decided this view; the next device-only update starts from it. */
  injected: boolean;
  /** Transition counters already accounted for by this view. */
  downsSeen: number;
  upsSeen: number;
}

/** An active injection. `ticksLeft` is Infinity for "until release()/clear()". */
export interface Injection {
  active: boolean;
  ticksLeft: number;
}

/** One Action: its controls, transition counters, both views and its injection. */
export interface ActionSlot {
  readonly name: string;
  /** Position in the runtime's Action list (indexes the Action timing arrays). */
  readonly index: number;
  readonly buttons: ButtonSlot[];
  /** Any bound control is down right now. */
  deviceHeld: boolean;
  /** Monotonic counts of deviceHeld transitions. */
  downs: number;
  ups: number;
  readonly frame: ActionView;
  readonly tick: ActionView;
  readonly injection: Injection;
}

/*
 * Analog control values live in one Float64Array (InputRuntime's analog array), addressed by
 * index: a continuous 2D control (stick, D-pad, touch stick) uses [x, y] at its index; a relative
 * control (mouse delta, wheel, touch drag, pinch) uses [frameX, frameY, tickX, tickY], 1D ones only
 * the X entries. Typed-array reads and writes never box doubles, which keeps poll and latch
 * allocation-free (PERF-05) whatever mix of Bindings an Axis has.
 */
/** Offset of a relative control's Frame X accumulator. */
export const FRAME_X = 0;
/** Offset of a relative control's Frame Y accumulator. */
export const FRAME_Y = 1;
/** Offset of a relative control's Tick X accumulator. */
export const TICK_X = 2;
/** Offset of a relative control's Tick Y accumulator. */
export const TICK_Y = 3;

/** A Binding compiled against the slots it reads. */
export type AxisSource =
  | {
    readonly kind: "keys2d";
    readonly up: ButtonSlot;
    readonly down: ButtonSlot;
    readonly left: ButtonSlot;
    readonly right: ButtonSlot;
  }
  | { readonly kind: "keys1d"; readonly negative: ButtonSlot; readonly positive: ButtonSlot }
  | { readonly kind: "vector"; readonly index: number }
  | { readonly kind: "delta2d"; readonly index: number }
  | { readonly kind: "delta1d"; readonly index: number };

/** One Axis: its compiled sources, both views and its injection. */
export interface AxisSlot {
  readonly name: string;
  readonly dimension: "1d" | "2d";
  readonly sources: readonly AxisSource[];
  /** The views; 1D Axes use x only. Returned to callers (reused, never replaced). */
  readonly frame: Vec2;
  readonly tick: Vec2;
  readonly injection: Injection;
  /** The injected value [x, y] (1D: [value, 0]). */
  readonly injected: Float64Array;
}

/** 1 / sqrt(2): key composites are normalized to length 1 on diagonals. */
const DIAGONAL = Math.SQRT1_2;

/** A fresh, released view. */
export function newActionView(): ActionView {
  return {
    held: false,
    pressed: false,
    released: false,
    value: 0,
    injected: false,
    downsSeen: 0,
    upsSeen: 0,
  };
}

/** Start an injection for `ticks` Ticks (Infinity: until release()/clear(); 0: not at all). */
export function startInjection(injection: Injection, ticks: number): void {
  injection.ticksLeft = ticks;
  injection.active = ticks > 0;
}

/** Tick view: is the injection active for this Tick? Counts the Tick and ends it after the last. */
export function consumeInjectionTick(injection: Injection): boolean {
  if (!injection.active) return false;
  injection.ticksLeft -= 1;
  if (injection.ticksLeft <= 0) injection.active = false;
  return true;
}

/** Recompute whether any bound control holds the Action; count the transition if it changed. */
export function refreshDeviceHeld(action: ActionSlot): void {
  let held = false;
  for (let i = 0; i < action.buttons.length; i++) {
    if (action.buttons[i].down) {
      held = true;
      break;
    }
  }
  if (held === action.deviceHeld) return;
  action.deviceHeld = held;
  if (held) action.downs += 1;
  else action.ups += 1;
}

function deviceValue(action: ActionSlot): number {
  let value = 0;
  for (let i = 0; i < action.buttons.length; i++) {
    const button = action.buttons[i];
    if (button.value > value) value = button.value;
  }
  return value > 1 ? 1 : value;
}

/**
 * Advance one view of an Action. Three cases:
 * - injected now: held, value 1, pressed when it was not held before;
 * - the injection (or replay) just ended: back to the device, released unless the device holds it;
 * - devices only: edges from the transitions counted since this view last looked.
 */
export function updateActionView(action: ActionSlot, view: ActionView, injectedNow: boolean): void {
  const downs = action.downs - view.downsSeen;
  const ups = action.ups - view.upsSeen;
  view.downsSeen = action.downs;
  view.upsSeen = action.ups;
  const wasHeld = view.held;
  if (injectedNow) {
    view.pressed = !wasHeld;
    view.released = false;
    view.held = true;
    view.value = 1;
  } else if (view.injected) {
    view.held = action.deviceHeld;
    view.pressed = !wasHeld && view.held;
    view.released = wasHeld && !view.held;
    view.value = deviceValue(action);
  } else {
    view.held = action.deviceHeld;
    view.pressed = downs > 0;
    view.released = ups > 0;
    view.value = deviceValue(action);
  }
  view.injected = injectedNow;
}

/** Scratch for one source's value [x, y] (module-level: no allocation per call, single-threaded). */
const scratch = new Float64Array(2);

/**
 * Advance one view of an Axis: the injected value, or the largest-magnitude Binding. Values are
 * stored with `+ 0`, which turns -0 into 0: an Input Recording (JSON) cannot hold -0, so latched
 * values never contain it and a replay reproduces them bit for bit.
 */
export function updateAxisView(
  axis: AxisSlot,
  view: Vec2,
  injectedNow: boolean,
  tick: boolean,
  analog: Float64Array,
): void {
  if (injectedNow) {
    view.x = axis.injected[0] + 0;
    view.y = axis.injected[1] + 0;
    return;
  }
  let best = -1;
  let bestX = 0;
  let bestY = 0;
  for (let i = 0; i < axis.sources.length; i++) {
    readSource(axis.sources[i], tick, analog, scratch);
    const magnitude = scratch[0] * scratch[0] + scratch[1] * scratch[1];
    if (magnitude > best) {
      best = magnitude;
      bestX = scratch[0];
      bestY = scratch[1];
    }
  }
  view.x = bestX + 0;
  view.y = axis.dimension === "1d" ? 0 : bestY + 0;
}

/** Write one source's current value into `out` ([x, y]; 1D sources leave y at 0). */
function readSource(
  source: AxisSource,
  tick: boolean,
  analog: Float64Array,
  out: Float64Array,
): void {
  switch (source.kind) {
    case "keys2d": {
      const x = (source.right.down ? 1 : 0) - (source.left.down ? 1 : 0);
      const y = (source.up.down ? 1 : 0) - (source.down.down ? 1 : 0);
      const scale = x !== 0 && y !== 0 ? DIAGONAL : 1;
      out[0] = x * scale;
      out[1] = y * scale;
      return;
    }
    case "keys1d":
      out[0] = (source.positive.down ? 1 : 0) - (source.negative.down ? 1 : 0);
      out[1] = 0;
      return;
    case "vector":
      out[0] = analog[source.index];
      out[1] = analog[source.index + 1];
      return;
    case "delta2d":
      out[0] = analog[source.index + (tick ? TICK_X : FRAME_X)];
      out[1] = analog[source.index + (tick ? TICK_Y : FRAME_Y)];
      return;
    case "delta1d":
      out[0] = analog[source.index + (tick ? TICK_X : FRAME_X)];
      out[1] = 0;
      return;
  }
}
