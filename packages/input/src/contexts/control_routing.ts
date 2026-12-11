/**
 * Control routing (INP-06, M05 contract §8.3 rules 1–3): which Binding Context consumes each
 * physical control, compiled into the slots at every push, release and Binding change so that
 * `setButton`, `input.poll` and `input.latch` stay as cheap as before (no per-event walk).
 *
 * 1. The active contexts are the top of the stack and, while the current one passes
 *    (`below: "pass"`), the next one down, until a blocking context or the bottom.
 * 2. Each physical control (each key of a composite, each analog control as a whole) belongs to the
 *    highest active context that binds it; lower contexts never see it, through any Binding. The
 *    claim is stored per (target, control): `ButtonSlot.claimedBy`, `ActionSlot.buttons` (refilled
 *    in place) and the `claimed` flags of Axis sources.
 * 3. A target whose context is not active is not live: on live → not live it is released (one
 *    `released` edge per view) and its pending edges are dropped; on not live → live its cursors
 *    sync in both views and the relative controls it reads are drained.
 *
 * Internal module.
 *
 * @module
 */

import type { Binding } from "../bindings.ts";
import {
  buttonSlot,
  compileAxisSource,
  type DeviceState,
  drainDelta,
  KEY_COMPOSITES,
} from "../input_runtime_devices.ts";
import {
  type ActionSlot,
  type AxisSlot,
  type ButtonSlot,
  setDeviceHeld,
  syncCursors,
} from "../input_slots.ts";
import type { ResolvedBindingContext } from "./context_definitions.ts";

/**
 * The physical controls of a Binding: each key of a composite, else the control id itself.
 * Allocates (use it on recompilation and in conflict scans, never per Frame).
 */
export function bindingControls(binding: Binding): string[] {
  if (typeof binding === "object") {
    return binding.composite === "2d"
      ? [binding.up, binding.down, binding.left, binding.right]
      : [binding.negative, binding.positive];
  }
  const keys = KEY_COMPOSITES[binding];
  return keys === undefined ? [binding] : [...keys];
}

/** The Binding list of a slot that was never compiled (identity differs from every real list). */
export const UNCOMPILED: readonly Binding[] = /* @__PURE__ */ Object.freeze([]);

/**
 * The active contexts, highest first (§8.3 rule 1): the top, then further down while the context
 * above passes. A name pushed twice counts once.
 */
export function activeContexts(
  stack: readonly string[],
  definition: (name: string) => ResolvedBindingContext | undefined,
): string[] {
  const active: string[] = [];
  for (let i = stack.length - 1; i >= 0; i--) {
    const name = stack[i];
    if (!active.includes(name)) active.push(name);
    if (definition(name)?.below !== "pass") break;
  }
  return active;
}

/** What one recompilation reads. */
export interface RoutingInputs {
  readonly actions: readonly ActionSlot[];
  readonly axes: readonly AxisSlot[];
  readonly devices: DeviceState;
  /** Active contexts, highest first ({@link activeContexts}). */
  readonly active: readonly string[];
  /** Resolved context definitions by name. */
  readonly definition: (name: string) => ResolvedBindingContext | undefined;
  /** The context owning a target. */
  readonly contextOf: (target: string) => string;
  /** The target's current Bindings (the same array until the target changes). */
  readonly bindingsOf: (target: string) => readonly Binding[];
}

/**
 * Recompile every slot from the current Bindings and the active contexts (rules 1–3). It does not
 * refresh `deviceHeld` of live Actions: the runtime suppresses held controls first and refreshes
 * afterwards, so a target that becomes live never sees a press that started before the change.
 */
export function compileRouting(inputs: RoutingInputs): void {
  const { actions, axes, devices, active } = inputs;
  const claims = claimControls(inputs);
  for (const slot of devices.buttonList) {
    slot.claimedBy.length = 0;
    slot.routed = false;
  }
  for (const action of actions) {
    rebuildActionControls(action, inputs);
    const context = inputs.contextOf(action.name);
    const live = active.includes(context);
    if (action.live && !live) {
      setDeviceHeld(action, false);
      action.rawHeld = false;
      action.frame.dropPending = true;
      action.tick.dropPending = true;
    } else if (!action.live && live) {
      syncCursors(action, action.frame);
      syncCursors(action, action.tick);
    }
    action.live = live;
    action.buttons.length = 0;
    if (!live) continue;
    for (const button of action.bound) {
      if (claims.get(button.id) !== context) continue;
      action.buttons.push(button);
      button.claimedBy.push(action);
      button.routed = true;
    }
  }
  for (const axis of axes) {
    rebuildAxisSources(axis, inputs);
    const context = inputs.contextOf(axis.name);
    const live = active.includes(context);
    if (!axis.live && live) drainAxisDeltas(axis, devices);
    axis.live = live;
    for (const source of axis.sources) {
      if (source.kind === "keys2d" || source.kind === "keys1d") {
        const keys = source.kind === "keys2d"
          ? [source.up, source.down, source.left, source.right]
          : [source.negative, source.positive];
        keys.forEach((key, i) => {
          source.claimed[i] = claims.get(key.id) !== context;
          if (live && !source.claimed[i]) key.routed = true;
        });
      } else {
        source.claimedWhole = claims.get(source.id) !== context;
      }
    }
  }
}

/** Control id -> the highest active context that binds it. */
function claimControls(inputs: RoutingInputs): Map<string, string> {
  const claims = new Map<string, string>();
  for (const name of inputs.active) {
    const definition = inputs.definition(name);
    if (definition === undefined) continue;
    for (const target of [...definition.actions, ...definition.axes]) {
      for (const binding of inputs.bindingsOf(target)) {
        for (const control of bindingControls(binding)) {
          if (!claims.has(control)) claims.set(control, name);
        }
      }
    }
  }
  return claims;
}

/** Rebuild `action.bound` when its Binding list changed (identity). */
function rebuildActionControls(action: ActionSlot, inputs: RoutingInputs): void {
  const bindings = inputs.bindingsOf(action.name);
  if (bindings === action.bindings) return;
  action.bindings = bindings;
  action.bound.length = 0;
  for (const binding of bindings) {
    for (const control of bindingControls(binding)) {
      const button: ButtonSlot = buttonSlot(inputs.devices, control);
      if (!action.bound.includes(button)) action.bound.push(button);
    }
  }
}

/** Recompile `axis.sources` when its Binding list changed (identity). */
function rebuildAxisSources(axis: AxisSlot, inputs: RoutingInputs): void {
  const bindings = inputs.bindingsOf(axis.name);
  if (bindings === axis.bindings) return;
  axis.bindings = bindings;
  axis.sources.length = 0;
  for (const binding of bindings) axis.sources.push(compileAxisSource(inputs.devices, binding));
}

/** Drain the relative controls an Axis reads (they never carry movement across a switch). */
function drainAxisDeltas(axis: AxisSlot, devices: DeviceState): void {
  for (const source of axis.sources) {
    if (source.kind === "delta1d" || source.kind === "delta2d") drainDelta(devices, source.index);
  }
}
