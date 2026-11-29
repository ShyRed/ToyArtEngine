/**
 * The routing half of the `input` Resource (INP-06, INP-07, INP-13; M05 contract §8.3–§8.7): owns
 * `input.contexts` and `input.bindings`, recompiles control routing whenever either changes,
 * suppresses held controls, releases everything for `releaseAll` and window blur, and runs the
 * pending `captureNext`. {@link InputRuntime} delegates its §20.2 seams here.
 *
 * Internal module.
 *
 * @module
 */

import { inputErrors } from "../input_errors.ts";
import type { Binding } from "../bindings.ts";
import {
  type DeviceState,
  setButtonState,
  suppressHeld,
  type SuppressionScope,
} from "../input_runtime_devices.ts";
import { type ActionSlot, type AxisSlot, refreshDeviceHeld } from "../input_slots.ts";
import type { PhaseSource } from "../input_state.ts";
import type { ResolvedInputOptions } from "../resolve_input_options.ts";
import {
  type BindingsControlRuntime,
  createBindingsControl,
} from "../bindings/bindings_control.ts";
import { type CaptureHost, type CaptureOptions, PendingCapture } from "../bindings/capture.ts";
import {
  type BindingContextsRuntime,
  createBindingContexts,
  type RoutingHost,
} from "./binding_contexts.ts";
import { activeContexts, compileRouting } from "./control_routing.ts";
import { heldReaders, suppressChangedHeld } from "./held_readers.ts";

/** True for the three Tick phases (preTick, tick, postTick). */
export function isTickPhase(phase: PhaseSource["phase"]): boolean {
  return phase === "preTick" || phase === "tick" || phase === "postTick";
}

/** Contexts, Bindings, routing, suppression and capture of one runtime. */
export class InputRouting implements RoutingHost, CaptureHost {
  readonly contexts: BindingContextsRuntime;
  readonly bindings: BindingsControlRuntime;
  readonly #world: PhaseSource;
  readonly #actions: readonly ActionSlot[];
  readonly #axes: readonly AxisSlot[];
  readonly #devices: DeviceState;
  #capture: PendingCapture | null = null;

  constructor(
    world: PhaseSource,
    options: ResolvedInputOptions,
    actions: readonly ActionSlot[],
    axes: readonly AxisSlot[],
    devices: DeviceState,
  ) {
    this.#world = world;
    this.#actions = actions;
    this.#axes = axes;
    this.#devices = devices;
    this.contexts = createBindingContexts(this, options.contexts);
    this.bindings = createBindingsControl(this, options);
    this.#compile();
  }

  /** The pending capture, or null (device adapters feed it). */
  get capture(): PendingCapture | null {
    return this.#capture;
  }

  /** False inside Tick phases, where routing must stay fixed. */
  routingChangeAllowed(): boolean {
    return !isTickPhase(this.#world.phase);
  }

  /** TAE3017 when `world.phase` is a Tick phase: routing must stay fixed for a whole Tick. */
  assertRoutingChangeAllowed(operation: string): void {
    const phase = this.#world.phase;
    if (isTickPhase(phase)) throw inputErrors.inputChangeInsideTick({ operation, phase: phase! });
  }

  /**
   * Full routing change (§8.3 rules 1–4): recompile claims and liveness, suppress every held
   * control whose live targets changed (rule 4 implementation note: a control that keeps driving
   * the same targets stays live), then refresh every live Action.
   */
  setRouting(): void {
    const before = heldReaders(this.#actions, this.#axes, this.#devices);
    this.#compile();
    suppressChangedHeld(
      this.#devices,
      before,
      heldReaders(this.#actions, this.#axes, this.#devices),
    );
    for (const action of this.#actions) refreshDeviceHeld(action);
  }

  /** Marks every control that is down now as suppressed until its next up (rule 4), then refreshes. */
  suppressHeldControls(): void {
    this.#suppress("all");
  }

  /** `input.releaseAll()`: rule 3 for every Action (one `released` edge, pending edges dropped) and rule 4. */
  releaseAll(): void {
    this.assertRoutingChangeAllowed("input.releaseAll()");
    this.#dropPendingEverywhere();
    this.#suppress("all");
  }

  /**
   * Window blur or a hidden page (§8.3): keyboard, mouse and touch buttons go up as in M01 (their
   * up event may never arrive), rule 3 for every Action, gamepad controls and the touch stick are
   * suppressed (re-polled or re-reported, so their up transition is seen), and a pending capture
   * is cancelled. Touch buttons go up rather than being suppressed: their pointerup may never come
   * either (implementation note, contract §8.3).
   */
  releaseForBlur(): void {
    for (const slot of this.#devices.buttonList) {
      if (slot.id.startsWith("Gamepad.")) continue;
      setButtonState(this.#devices, slot.id, false, 0);
    }
    this.#dropPendingEverywhere();
    this.#suppress("gamepadAndTouch");
    this.cancelCapture();
  }

  /** Starts a capture: TAE3013 while one is pending; pushes `blocked` until it ends. */
  beginCapture(options: CaptureOptions, resolve: (binding: Binding | null) => void): void {
    if (this.#capture !== null) throw inputErrors.captureInProgress({});
    const release = this.contexts.push("blocked", { reason: "captureNext" });
    // An already aborted signal ends the capture inside the constructor: it is never stored.
    const capture = new PendingCapture(
      options,
      resolve,
      () => {
        this.#capture = null;
        release();
      },
      () => this.routingChangeAllowed(),
    );
    if (!capture.done) this.#capture = capture;
  }

  /** Ends the pending capture with `binding` (the control the Player pressed). */
  endCapture(binding: Binding): void {
    this.#capture?.finish(binding);
  }

  /** Cancels the pending capture, if any (it resolves null). */
  cancelCapture(): void {
    this.#capture?.finish(null);
  }

  #compile(): void {
    const contexts = this.contexts;
    const bindings = this.bindings;
    compileRouting({
      actions: this.#actions,
      axes: this.#axes,
      devices: this.#devices,
      active: activeContexts(contexts.stack, contexts.definition),
      definition: contexts.definition,
      contextOf: (target) => bindings.contextOf(target as never),
      bindingsOf: (target) => bindings.of(target as never),
    });
  }

  #suppress(scope: SuppressionScope): void {
    suppressHeld(this.#devices, scope);
    for (const action of this.#actions) refreshDeviceHeld(action);
  }

  #dropPendingEverywhere(): void {
    for (const action of this.#actions) {
      action.frame.dropPending = true;
      action.tick.dropPending = true;
    }
  }
}
