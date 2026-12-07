/**
 * The internal slot model behind the `input` Resource: raw control state (buttons, analog values),
 * one slot per Action and Axis with a Frame view and a Tick view, and the pure functions that
 * advance a view. `input_runtime.ts` owns the slots; the recorder, the replayer and the Action timing
 * read and write the Tick views through these types.
 *
 * Since M05 (contract §8.3) the slots also carry the Binding Context routing:
 * - `ActionSlot.live` / `AxisSlot.live`: the target's context is active. A not-live target reads as
 *   released (one `released` edge when its view last reported held) and drops pending edges;
 * - `ButtonSlot.suppressed`: the control was down when routing changed and drives nothing until
 *   its next up transition;
 * - `ButtonSlot.claimedBy` and the per-key `claimed` flags of Axis sources: the highest active
 *   context that binds a control consumes it, so lower contexts never see it.
 *
 * Injections and replays ignore all three (they are the Tick truth for tests and recordings).
 *
 * Internal module (not exported from mod.ts).
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";
import type { Binding } from "./bindings.ts";

/** Raw state of one button-like control (key, mouse button, gamepad button, touch button). */
export interface ButtonSlot {
  readonly id: string;
  /** Reported down by its device (raw, whatever the routing says). */
  down: boolean;
  /** 0..1; digital controls use 0 or 1, triggers their analog value. */
  value: number;
  /** Down when routing last changed: drives no target until its next up transition (§8.3 rule 4). */
  suppressed: boolean;
  /** The live Actions of the claiming context that bind this control (refreshed when it changes). */
  readonly claimedBy: ActionSlot[];
  /** Some live Action or Axis reads this control after the claims (keyboard preventDefault). */
  routed: boolean;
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
  /**
   * The Action lost its context (or `releaseAll` ran) since this view last updated: the next
   * device update reports one `released` edge when the view was held and drops pending edges.
   */
  dropPending: boolean;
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
  /** The Binding list the slot was compiled from (identity compared on recompilation). */
  bindings: readonly Binding[];
  /** Every control of the current Bindings, without duplicates. */
  readonly bound: ButtonSlot[];
  /** The controls this Action owns after the claims (refilled in place on recompilation). */
  readonly buttons: ButtonSlot[];
  /** The Action's Binding Context is active. */
  live: boolean;
  /**
   * Any owned, unsuppressed control is down right now (always false while not live); for a
   * toggled Action, flipped by each new press instead.
   */
  deviceHeld: boolean;
  /** Hold-to-toggle is on for this Action (`input.toggleActions` with `input.toggleMode`). */
  toggle: boolean;
  /** Whether the controls themselves were down at the last refresh (toggle edge detection). */
  rawHeld: boolean;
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

/**
 * A Binding compiled against the slots it reads. The `claimed` flags are set on recompilation: a
 * claimed key reads as up, a claimed analog control as 0 (a higher active context consumes it).
 */
export type AxisSource =
  | {
    readonly kind: "keys2d";
    readonly up: ButtonSlot;
    readonly down: ButtonSlot;
    readonly left: ButtonSlot;
    readonly right: ButtonSlot;
    /** Claimed flags per key, in the order up, down, left, right. */
    readonly claimed: boolean[];
  }
  | {
    readonly kind: "keys1d";
    readonly negative: ButtonSlot;
    readonly positive: ButtonSlot;
    /** Claimed flags per key, in the order negative, positive. */
    readonly claimed: boolean[];
  }
  | { readonly kind: "vector"; readonly id: string; readonly index: number; claimedWhole: boolean }
  | { readonly kind: "delta2d"; readonly id: string; readonly index: number; claimedWhole: boolean }
  | {
    readonly kind: "delta1d";
    readonly id: string;
    readonly index: number;
    claimedWhole: boolean;
  };

/** One Axis: its compiled sources, both views and its injection. */
export interface AxisSlot {
  readonly name: string;
  readonly dimension: "1d" | "2d";
  /** The Binding list the sources were compiled from (identity compared on recompilation). */
  bindings: readonly Binding[];
  /** One compiled source per Binding (refilled in place when the Bindings change). */
  readonly sources: AxisSource[];
  /** The Axis's Binding Context is active; a not-live Axis reads 0. */
  live: boolean;
  /** The views; 1D Axes use x only. Returned to callers (reused, never replaced). */
  readonly frame: Vec2;
  readonly tick: Vec2;
  readonly injection: Injection;
  /** The injected value [x, y] (1D: [value, 0]). */
  readonly injected: Float64Array;
  /**
   * [0]: multiplies the device value of both views (default 1; Target Assist's sticky aim slows
   * `look` through it, M18 §12.6). Injected values are never scaled.
   */
  readonly scale: Float64Array;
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
    dropPending: false,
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

/** Down for routing purposes: reported down and not suppressed. */
export function isEffectivelyDown(button: ButtonSlot): boolean {
  return button.down && !button.suppressed;
}

/**
 * Recompute whether any owned control holds the Action; count the transition if it changed.
 * Not-live Actions are skipped (their deviceHeld stays false); suppressed controls are ignored.
 */
export function refreshDeviceHeld(action: ActionSlot): void {
  if (!action.live) return;
  let held = false;
  for (let i = 0; i < action.buttons.length; i++) {
    if (isEffectivelyDown(action.buttons[i])) {
      held = true;
      break;
    }
  }
  if (action.toggle) {
    // Hold-to-toggle (M18 §13.6): each new press of the controls flips the held state.
    if (held && !action.rawHeld) setDeviceHeld(action, !action.deviceHeld);
    action.rawHeld = held;
    return;
  }
  action.rawHeld = held;
  setDeviceHeld(action, held);
}

/** Set deviceHeld and count the transition when it changes (counters stay balanced). */
export function setDeviceHeld(action: ActionSlot, held: boolean): void {
  if (held === action.deviceHeld) return;
  action.deviceHeld = held;
  if (held) action.downs += 1;
  else action.ups += 1;
}

function deviceValue(action: ActionSlot): number {
  if (action.toggle) return action.deviceHeld ? 1 : 0;
  let value = 0;
  for (let i = 0; i < action.buttons.length; i++) {
    const button = action.buttons[i];
    if (!button.suppressed && button.value > value) value = button.value;
  }
  return value > 1 ? 1 : value;
}

/** Sync a view's transition cursors so no transition counted so far surfaces in it. */
export function syncCursors(action: ActionSlot, view: ActionView): void {
  view.downsSeen = action.downs;
  view.upsSeen = action.ups;
}

/**
 * Advance one view of an Action. Four cases:
 * - injected now: held, value 1, pressed when it was not held before (contexts are ignored);
 * - not live or a pending drop (§8.3 rule 3): released when the view was held, nothing else, and
 *   the cursors sync so pending presses never surface;
 * - the injection (or replay) just ended: back to the device, released unless the device holds it;
 * - devices only: edges from the transitions counted since this view last looked.
 */
export function updateActionView(action: ActionSlot, view: ActionView, injectedNow: boolean): void {
  const wasHeld = view.held;
  if (injectedNow) {
    syncCursors(action, view);
    view.pressed = !wasHeld;
    view.released = false;
    view.held = true;
    view.value = 1;
  } else if (!action.live || view.dropPending) {
    syncCursors(action, view);
    view.released = wasHeld;
    view.pressed = false;
    view.held = false;
    view.value = 0;
    view.dropPending = false;
  } else if (view.injected) {
    syncCursors(action, view);
    view.held = action.deviceHeld;
    view.pressed = !wasHeld && view.held;
    view.released = wasHeld && !view.held;
    view.value = deviceValue(action);
  } else {
    const downs = action.downs - view.downsSeen;
    const ups = action.ups - view.upsSeen;
    syncCursors(action, view);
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
 * Advance one view of an Axis: the injected value, 0 while not live, or the largest-magnitude
 * Binding. Values are stored with `+ 0`, which turns -0 into 0: an Input Recording (JSON) cannot
 * hold -0, so latched values never contain it and a replay reproduces them bit for bit.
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
  if (!axis.live) {
    view.x = 0;
    view.y = 0;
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
  const scale = axis.scale[0];
  view.x = bestX * scale + 0;
  view.y = axis.dimension === "1d" ? 0 : bestY * scale + 0;
}

/** 1 when the key drives the composite: down, not suppressed, not claimed by a higher context. */
function keyValue(button: ButtonSlot, claimed: boolean): number {
  return !claimed && isEffectivelyDown(button) ? 1 : 0;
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
      const claimed = source.claimed;
      const x = keyValue(source.right, claimed[3]) - keyValue(source.left, claimed[2]);
      const y = keyValue(source.up, claimed[0]) - keyValue(source.down, claimed[1]);
      const scale = x !== 0 && y !== 0 ? DIAGONAL : 1;
      out[0] = x * scale;
      out[1] = y * scale;
      return;
    }
    case "keys1d":
      out[0] = keyValue(source.positive, source.claimed[1]) -
        keyValue(source.negative, source.claimed[0]);
      out[1] = 0;
      return;
    case "vector":
      out[0] = source.claimedWhole ? 0 : analog[source.index];
      out[1] = source.claimedWhole ? 0 : analog[source.index + 1];
      return;
    case "delta2d":
      out[0] = source.claimedWhole ? 0 : analog[source.index + (tick ? TICK_X : FRAME_X)];
      out[1] = source.claimedWhole ? 0 : analog[source.index + (tick ? TICK_Y : FRAME_Y)];
      return;
    case "delta1d":
      out[0] = source.claimedWhole ? 0 : analog[source.index + (tick ? TICK_X : FRAME_X)];
      out[1] = 0;
      return;
  }
}
