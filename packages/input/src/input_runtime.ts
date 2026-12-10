/**
 * The `input` Resource value (INP-04, INP-05, INP-12): {@link InputRuntime} implements
 * {@link GameInput} for readers and injectors, and exposes the device-facing methods adapters use
 * and the System entry points (`pollFrame`, `latchTick`).
 *
 * Device adapters write raw control state into it (buttons, sticks, deltas); `input.poll` turns
 * that into the Frame view and `input.latch` into the Tick view. Reads pick the view from
 * `world.phase`, so a Tick's input is deterministic and replayable while frame-phase code still
 * sees the freshest values.
 *
 * Edges are counted, not sampled: every down/up transition of an Action increments a counter at the
 * moment it happens, and each view compares the counters with the values it saw last time. A tap
 * that starts and ends between two Ticks therefore still reports `pressed` (and `released`) in the
 * next Tick, and a press is never reported twice.
 *
 * The types live in `input_state.ts`, the raw device state in `input_runtime_devices.ts`, the slot
 * model and view updates in `input_slots.ts`, the modifier counters in `action_timing.ts`,
 * recording and replay in `recording/` (loaded on demand through `recording_loader.ts`); this file
 * wires them into the poll and the latch.
 *
 * Internal module: the input Plugin creates the runtime; engine reads it through `getGameInput`.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";
import { didYouMean, timer } from "@toyart/core";
import { ActionTiming } from "./action_timing.ts";
import { describeValue } from "./bindings.ts";
import type { Binding } from "./bindings.ts";
import { inputErrors } from "./input_errors.ts";
import type { ActionName, AxisName, AxisValue } from "./input_names.ts";
import {
  type ActionSlot,
  type ActionView,
  type AxisSlot,
  consumeInjectionTick,
  newActionView,
  refreshDeviceHeld,
  startInjection,
  updateActionView,
  updateAxisView,
} from "./input_slots.ts";
import * as devices from "./input_runtime_devices.ts";
import type {
  Delta1dControl,
  Delta2dControl,
  GameInput,
  InjectOptions,
  InputClock,
  InputDevice,
  PhaseSource,
  VectorControl,
} from "./input_state.ts";
import type { InputRecording } from "./recording/input_recording.ts";
import type { InputRecorder } from "./recording/recorder.ts";
import type { InputReplayer } from "./recording/replayer.ts";
import { type InputRecordingCode, loadedInputRecordingCode } from "./recording/recording_loader.ts";
import type { RecordingStreamHost } from "./recording/stream_host.ts";
import type { ResolvedInputOptions } from "./resolve_input_options.ts";
import type { BindingContextsRuntime } from "./contexts/binding_contexts.ts";
import type { BindingsControlRuntime } from "./bindings/bindings_control.ts";
import {
  captureNextControl,
  type CaptureOptions,
  type PendingCapture,
} from "./bindings/capture.ts";
import type { BindingDeviceKind } from "./bindings.ts";
import { InputRouting, isTickPhase } from "./contexts/input_routing.ts";
import { UNCOMPILED } from "./contexts/control_routing.ts";
import { releaseToggled, setToggleSlots } from "./toggle_actions.ts";

export { isTickPhase } from "./contexts/input_routing.ts";

/**
 * The `input` Resource value: implements {@link GameInput} for readers and injectors, and exposes
 * the device-facing methods adapters use (`setButton`, `setVector`, `addDelta2d`, ...) and the
 * System entry points (`pollFrame`, `latchTick`). Only `@toyart/input` uses those directly.
 */
export class InputRuntime implements GameInput {
  /** The validated options this runtime was built from (adapters read deadzone, pointerLock, ...). */
  readonly options: ResolvedInputOptions;
  readonly #world: PhaseSource;
  readonly #clock: InputClock;
  /** Latches so far, and that count at the start of the current Frame (replayed Frame edges). */
  #latches = 0;
  #latchesBeforeFrame = 0;
  readonly #actions: ActionSlot[] = [];
  readonly #actionsByName = new Map<string, ActionSlot>();
  readonly #axes: AxisSlot[] = [];
  readonly #axesByName = new Map<string, AxisSlot>();
  /** Raw control state written by the device adapters (input_runtime_devices.ts). */
  readonly #devices = devices.createDeviceState();
  readonly #timing: ActionTiming;
  #tickDevice: InputDevice = "none";
  /** time.tick of the latest latch (modifiers compare against it). */
  #latchedTick = 0;
  #recorder: InputRecorder | null = null;
  #replayer: InputReplayer | null = null;
  /** The Local Player driver's recording streams (slot 0 only, M20 §7.3), or null. */
  #streams: RecordingStreamHost | null = null;
  /** Increments whenever the Active Device changes (M05 §8.7). */
  #deviceVersion = 0;
  #defaultDevice: BindingDeviceKind = "keyboardMouse";
  /** Binding Contexts, Bindings, routing, suppression and capture (M05 §8.3–§8.7). */
  readonly #routing: InputRouting;
  /** The slots of `options.toggleActions` and whether hold-to-toggle is on (M18 §13.6). */
  readonly #toggleSlots: readonly ActionSlot[];
  #toggleMode = false;

  constructor(world: PhaseSource, options: ResolvedInputOptions, clock: InputClock) {
    this.#world = world;
    this.#clock = clock;
    this.options = options;
    for (const action of options.actions) this.#addAction(action.name);
    for (const axis of options.axes) this.#addAxis(axis.name, axis.dimension);
    this.#toggleSlots = options.toggleActions.map((name) => this.#actionsByName.get(name)!);
    this.#timing = new ActionTiming(this.#actions.length);
    // Compiles every slot from the Bindings and the initial stack ["gameplay"].
    this.#routing = new InputRouting(world, options, this.#actions, this.#axes, this.#devices);
  }

  // ---------------------------------------------------------------- Input (reading)

  /** Device the Player used last (Frame-current). */
  get device(): InputDevice {
    return this.#devices.device;
  }

  /** The device latched for the current (or latest) Tick. */
  get tickDevice(): InputDevice {
    return this.#tickDevice;
  }

  pressed(action: ActionName): boolean {
    return this.#actionView(action).pressed && this.#replayEdgesVisible();
  }

  released(action: ActionName): boolean {
    return this.#actionView(action).released && this.#replayEdgesVisible();
  }

  held(action: ActionName): boolean {
    return this.#actionView(action).held;
  }

  value(action: ActionName): number {
    return this.#actionView(action).value;
  }

  axis<K extends AxisName>(name: K): Readonly<AxisValue<K>> {
    const slot = this.#axis(name);
    const view = this.#readsTickView() ? slot.tick : slot.frame;
    const value: number | Vec2 = slot.dimension === "1d" ? view.x : view;
    return value as unknown as Readonly<AxisValue<K>>;
  }

  // ---------------------------------------------------------------- Input (M05 members)

  /** The Binding Context stack (M05 §8.3). */
  get contexts(): BindingContextsRuntime {
    return this.#routing.contexts;
  }

  /** Rebinding, presets, conflicts and Glyph lookup (M05 §8.4). */
  get bindings(): BindingsControlRuntime {
    return this.#routing.bindings;
  }

  /** Increments whenever `device` (the Active Device) changes (M05 §8.7). */
  get deviceVersion(): number {
    return this.#deviceVersion;
  }

  /** The device assumed while `device` is "none": set by attachDevices (M05 §8.7). */
  get defaultDevice(): BindingDeviceKind {
    return this.#defaultDevice;
  }

  /** Release every Action and suppress every held control (INP-13, M05 §8.3). TAE3017 inside Ticks. */
  releaseAll(): void {
    this.#routing.releaseAll();
    releaseToggled(this.#toggleSlots);
  }

  /** The next control the Player presses (M05 §8.6); null when cancelled. */
  captureNext(options?: CaptureOptions): Promise<Binding | null> {
    return captureNextControl(this.#routing, options);
  }

  // ---------------------------------------------------------------- routing seams (M05 §20.2)

  /** Sets the device assumed while `device` is "none" (attachDevices, by touch-control visibility). */
  setDefaultDevice(device: BindingDeviceKind): void {
    this.#defaultDevice = device;
  }

  /**
   * Recompiles which context consumes each control (M05 §8.3), after a push, a release or a Binding
   * change: claims, liveness, suppression of held controls, refresh of live Actions.
   */
  setRouting(): void {
    this.#routing.setRouting();
  }

  /** TAE3017 when `world.phase` is a Tick phase: routing must stay fixed for a whole Tick. */
  assertRoutingChangeAllowed(operation: string): void {
    this.#routing.assertRoutingChangeAllowed(operation);
  }

  /** False inside Tick phases (the keyboard adapter skips `releaseAll` on focus there). */
  routingChangeAllowed(): boolean {
    return this.#routing.routingChangeAllowed();
  }

  /** Marks every control that is down now as suppressed until its next up (M05 §8.3 rule 4). */
  suppressHeldControls(): void {
    this.#routing.suppressHeldControls();
  }

  /** Window blur / hidden page (M05 §8.3): keys and mouse buttons up, gamepad and touch suppressed. */
  releaseForBlur(): void {
    this.#routing.releaseForBlur();
  }

  /** Starts a capture (captureNext); TAE3013 while one is pending. */
  beginCapture(options: CaptureOptions, resolve: (binding: Binding | null) => void): void {
    this.#routing.beginCapture(options, resolve);
  }

  /** Ends the pending capture with `binding` (the control the Player pressed). */
  endCapture(binding: Binding): void {
    this.#routing.endCapture(binding);
  }

  /** Cancels the pending capture, if any (it resolves null). */
  cancelCapture(): void {
    this.#routing.cancelCapture();
  }

  /** The pending capture the device adapters feed, or null (M05 §8.6). */
  get capture(): PendingCapture | null {
    return this.#routing.capture;
  }

  // ---------------------------------------------------------------- Input (modifiers)

  pressedWithin(action: ActionName, seconds: number): boolean {
    const index = this.#action(action).index;
    const window = timer.windowTicks(this.#clock, seconds);
    return this.#timing.pressedWithin(index, this.#latchedTick, window);
  }

  heldFor(action: ActionName): number {
    const index = this.#action(action).index;
    return this.#timing.heldTicks(index, this.#latchedTick) * this.#clock.fixedDelta;
  }

  tapped(action: ActionName): boolean {
    return this.#timing.tapped(this.#action(action).index);
  }

  doubleTapped(action: ActionName): boolean {
    return this.#timing.doubleTapped(this.#action(action).index);
  }

  chordPressed(a: ActionName, b: ActionName, c?: ActionName): boolean {
    const first = this.#action(a).tick;
    const second = this.#action(b).tick;
    const third = c === undefined ? null : this.#action(c).tick;
    if (!first.held || !second.held || (third !== null && !third.held)) return false;
    return first.pressed || second.pressed || (third !== null && third.pressed);
  }

  consume(action: ActionName): void {
    const slot = this.#action(action);
    const phase = this.#world.phase;
    if (!isTickPhase(phase)) {
      throw inputErrors.inputConsumeOutsideTick({
        action: String(action),
        phase: phase === null ? "outside phases" : `in phase ${phase}`,
      });
    }
    this.#timing.consume(slot.index);
  }

  // ---------------------------------------------------------------- GameInput (injection)

  press(action: ActionName, options?: InjectOptions): void {
    const slot = this.#action(action);
    startInjection(slot.injection, injectTicks(options, `press("${action}", { ticks })`));
  }

  release(action: ActionName): void {
    this.#action(action).injection.active = false;
  }

  setAxis<K extends AxisName>(axis: K, value: AxisValue<K>, options?: InjectOptions): void {
    const slot = this.#axis(axis);
    const untyped: unknown = value;
    if (slot.dimension === "2d") {
      const vector = untyped as Partial<Vec2> | null;
      if (
        typeof vector !== "object" || vector === null || !Number.isFinite(vector.x) ||
        !Number.isFinite(vector.y)
      ) {
        throw inputErrors.invalidAxisValue({ axis, dimension: "2d", value: describeValue(value) });
      }
      const ticks = injectTicks(options, `setAxis("${axis}", value, { ticks })`);
      slot.injected[0] = vector.x as number;
      slot.injected[1] = vector.y as number;
      startInjection(slot.injection, ticks);
      return;
    }
    if (typeof untyped !== "number" || !Number.isFinite(untyped)) {
      throw inputErrors.invalidAxisValue({ axis, dimension: "1d", value: describeValue(value) });
    }
    const ticks = injectTicks(options, `setAxis("${axis}", value, { ticks })`);
    slot.injected[0] = untyped;
    slot.injected[1] = 0;
    startInjection(slot.injection, ticks);
  }

  clear(): void {
    for (const action of this.#actions) action.injection.active = false;
    for (const axis of this.#axes) axis.injection.active = false;
  }

  /** Hold-to-toggle for `options.toggleActions` (M18 §13.6; the `holdToToggle` setting). */
  get toggleMode(): boolean {
    return this.#toggleMode;
  }

  set toggleMode(on: boolean) {
    this.#toggleMode = on === true;
    setToggleSlots(this.#toggleSlots, this.#toggleMode);
  }

  /**
   * The scale cell of an Axis (M18 §12.6): `[0]` multiplies its device value in both views from the
   * next poll or latch (injections are not scaled). Target Assist writes it every Tick; numbers
   * pass through the array so no fractional call argument is boxed (PERF-05). TAE3001 for an
   * unknown name.
   */
  axisScale(axis: AxisName): Float64Array {
    return this.#axis(axis).scale;
  }

  // ---------------------------------------------------------------- GameInput (recording, replay)

  /** True while a replay runs. */
  get replaying(): boolean {
    return this.#replayer !== null;
  }

  startRecording(meta: InputRecording["meta"] = {}): void {
    this.#assertIdle("input.startRecording()");
    const code = this.#recordingCode("input.startRecording()");
    const problems = code.findMetaProblems(meta);
    if (problems.length > 0) {
      throw inputErrors.invalidInputRecording({ site: "input.startRecording(meta)" }, problems);
    }
    this.#recorder = new code.InputRecorder(this.#actions, this.#axes, this.#clock.tickRate, meta);
    this.#streams?.startRecording();
  }

  stopRecording(): InputRecording {
    const recorder = this.#recorder;
    if (recorder === null) {
      throw inputErrors.inputRecordingConflict({
        method: "input.stopRecording()",
        state: this.#replayer !== null ? "replaying" : "not recording",
      });
    }
    this.#recorder = null;
    const recording = recorder.finish();
    const streams = this.#streams?.stopRecording() ?? [];
    return streams.length === 0 ? recording : { ...recording, localPlayers: streams };
  }

  replay(recording: InputRecording): void {
    this.#assertIdle("input.replay()");
    const replayer = this.#createReplayer(recording, "input.replay()");
    const streams = recording.localPlayers ?? [];
    if (streams.length > 0) {
      if (this.#streams === null) {
        throw inputErrors.inputRecordingConflict({
          method: "input.replay()",
          state:
            "without Local Players (the recording has Local Player streams: set localPlayers.max)",
        });
      }
      this.#streams.checkReplay(recording);
      this.#streams.startReplay(recording);
    }
    this.#replayer = replayer.finished ? null : replayer;
  }

  stopReplay(): void {
    this.#replayer = null;
    this.#streams?.stopReplay();
  }

  /**
   * Validates `recording` against this runtime's Actions, Axes and tick rate (TAE3006) without
   * starting it. Internal: the Local Player driver checks the extra Players' streams with it.
   */
  checkReplay(recording: unknown): void {
    this.#createReplayer(recording, "input.checkReplay()");
  }

  /** Installs (or removes) the Local Player driver's recording streams. Internal (M20 §7.3). */
  setStreamHost(host: RecordingStreamHost | null): void {
    this.#streams = host;
  }

  /**
   * The Input Recording code (loaded on demand, M22 §2.3); TAE3007 for `method` while it is still
   * loading. The input Plugin's load awaits it, so once `game.start()` resolves it is always there.
   */
  #recordingCode(method: string): InputRecordingCode {
    const code = loadedInputRecordingCode();
    if (code === null) {
      throw inputErrors.inputRecordingConflict({
        method,
        state: "still loading its recording code (it is ready once game.start() resolves)",
      });
    }
    return code;
  }

  #createReplayer(recording: unknown, method: string): InputReplayer {
    return this.#recordingCode(method).createReplayer(recording, {
      actionsByName: this.#actionsByName,
      axesByName: this.#axesByName,
      tickRate: this.#clock.tickRate,
    });
  }

  // ---------------------------------------------------------------- Systems

  /**
   * `input.poll` (phase `input`): runs the device pollers (gamepads), then computes the Frame view:
   * Frame edges from the transitions since the previous poll, current values, active injections.
   */
  pollFrame(): void {
    this.#latchesBeforeFrame = this.#latches;
    devices.runPollers(this.#devices);
    this.#routing.capture?.advance(this.#clock.realDelta);
    for (let i = 0; i < this.#actions.length; i++) {
      const action = this.#actions[i];
      updateActionView(action, action.frame, action.injection.active);
    }
    const analog = this.#devices.analog;
    for (let i = 0; i < this.#axes.length; i++) {
      const axis = this.#axes[i];
      updateAxisView(axis, axis.frame, axis.injection.active, false, analog);
    }
    devices.clearFrameDeltas(this.#devices);
  }

  /**
   * `input.latch` (first System in `preTick`): computes the Tick view from every transition since
   * the previous latch and advances injection Tick counters; then a running replay overrides the
   * recorded Actions, Axes and `tickDevice`, the modifier counters advance, and a running
   * recording captures the result.
   */
  latchTick(): void {
    this.#latches += 1;
    for (let i = 0; i < this.#actions.length; i++) {
      const action = this.#actions[i];
      updateActionView(action, action.tick, consumeInjectionTick(action.injection));
    }
    const analog = this.#devices.analog;
    for (let i = 0; i < this.#axes.length; i++) {
      const axis = this.#axes[i];
      updateAxisView(axis, axis.tick, consumeInjectionTick(axis.injection), true, analog);
    }
    devices.clearTickDeltas(this.#devices);
    const replayer = this.#replayer;
    if (replayer !== null) {
      this.#tickDevice = replayer.apply();
      if (replayer.finished) this.#replayer = null;
    } else {
      this.#tickDevice = this.#devices.device;
    }
    const clock = this.#clock;
    this.#latchedTick = clock.tick;
    this.#timing.latch(
      this.#actions,
      clock.tick,
      timer.windowTicks(clock, this.options.tapSeconds),
      timer.windowTicks(clock, this.options.doubleTapSeconds),
    );
    this.#recorder?.capture(this.#tickDevice, clock.tick);
  }

  // ---------------------------------------------------------------- device-facing (adapters)

  /** True when some Binding reads this button id (a KeyCode, "Mouse.Left", "Gamepad.South", ...). */
  hasButton(id: string): boolean {
    return devices.hasButton(this.#devices, id);
  }

  /** True when a live target reads this button id after the context claims (M05 §8.7 preventDefault). */
  isRouted(id: string): boolean {
    return devices.isRouted(this.#devices, id);
  }

  /**
   * Report a button's state. Unbound ids are ignored. `value` defaults to 1 when down and 0 when
   * up (triggers pass their analog value). Action transitions are counted immediately for the
   * Actions that claim the control (M05 §8.3); a suppressed control drives nothing until it is up.
   */
  setButton(id: string, down: boolean, value: number = down ? 1 : 0): void {
    const slot = devices.setButtonState(this.#devices, id, down, value);
    if (slot === null) return;
    const claimedBy = slot.claimedBy;
    for (let i = 0; i < claimedBy.length; i++) refreshDeviceHeld(claimedBy[i]);
  }

  /**
   * Track a button id even while no Binding reads it, so its down state is known and a routing
   * change suppresses it while held (the gamepad adapter tracks all of its controls). Keys are not
   * tracked this way: an untracked key is never preventDefaulted.
   */
  trackButton(id: string): void {
    devices.buttonSlot(this.#devices, id);
  }

  /**
   * Marks button `id` down and suppressed until its next up, without a `pressed` edge in either
   * view (M20 §4.1: the press that joined or restored a Local Player). An Action that was held
   * through it is released like any suppression.
   */
  suppressPress(id: string): void {
    const slot = devices.buttonSlot(this.#devices, id);
    slot.down = true;
    slot.suppressed = true;
    for (let i = 0; i < slot.claimedBy.length; i++) refreshDeviceHeld(slot.claimedBy[i]);
  }

  /** True while the button is reported down by its device (suppressed or not). */
  isButtonDown(id: string): boolean {
    return devices.isButtonDown(this.#devices, id);
  }

  /** Report a continuous 2D control (already deadzoned and clamped by the adapter). */
  setVector(id: VectorControl, x: number, y: number): void {
    devices.setVector(this.#devices, id, x, y);
  }

  /** Add a relative 2D movement (pixels, y+ = up) to both views' accumulators. */
  addDelta2d(id: Delta2dControl, dx: number, dy: number): void {
    devices.addDelta2d(this.#devices, id, dx, dy);
  }

  /** Add a relative 1D movement (positive = up / zoom in) to both views' accumulators. */
  addDelta1d(id: Delta1dControl, delta: number): void {
    devices.addDelta1d(this.#devices, id, delta);
  }

  /** Remember the device the Player used last (`tickDevice` picks it up at the next latch). */
  noteDevice(device: Exclude<InputDevice, "none">): void {
    if (this.#devices.device !== device) this.#deviceVersion += 1;
    this.#devices.device = device;
  }

  /** Release every button except gamepad buttons (window blur; gamepads are re-polled each Frame). */
  releaseNonGamepadButtons(): void {
    for (const slot of this.#devices.buttonList) {
      if (!slot.id.startsWith("Gamepad.")) this.setButton(slot.id, false);
    }
  }

  /** Release every button and zero every continuous control (devices detached). */
  resetDevices(): void {
    for (const slot of this.#devices.buttonList) this.setButton(slot.id, false);
    devices.zeroVectors(this.#devices);
    releaseToggled(this.#toggleSlots);
  }

  /** Run `poll` at the start of every `input.poll` (gamepads). Returns the remover. */
  addPoller(poll: () => void): () => void {
    return devices.addPoller(this.#devices, poll);
  }

  // ---------------------------------------------------------------- internals

  /** Tick phases read the Tick view; so does every phase during a replay (it has no Frame data). */
  #readsTickView(): boolean {
    return this.#replayer !== null || isTickPhase(this.#world.phase);
  }

  /**
   * During a replay a Frame-phase read sees the edges (pressed, released) of the latest latch only
   * in the Frame that latched it, so a recorded press is never doubled in Frames without a Tick
   * (M01: Frame edges are never doubled). Always true outside a replay and in Tick phases.
   */
  #replayEdgesVisible(): boolean {
    return this.#replayer === null || isTickPhase(this.#world.phase) ||
      this.#latches > this.#latchesBeforeFrame;
  }

  #actionView(name: string): ActionView {
    const slot = this.#action(name);
    return this.#readsTickView() ? slot.tick : slot.frame;
  }

  #assertIdle(method: string): void {
    if (this.#recorder !== null || this.#replayer !== null) {
      throw inputErrors.inputRecordingConflict({
        method,
        state: this.#recorder !== null ? "recording" : "replaying",
      });
    }
  }

  #action(name: string): ActionSlot {
    const slot = this.#actionsByName.get(name);
    if (slot === undefined) {
      throw inputErrors.unknownInputName({
        kind: "Action",
        name: String(name),
        candidates: didYouMean(String(name), [...this.#actionsByName.keys()]),
      });
    }
    return slot;
  }

  #axis(name: string): AxisSlot {
    const slot = this.#axesByName.get(name);
    if (slot === undefined) {
      throw inputErrors.unknownInputName({
        kind: "Axis",
        name: String(name),
        candidates: didYouMean(String(name), [...this.#axesByName.keys()]),
      });
    }
    return slot;
  }

  #addAction(name: string): void {
    const action: ActionSlot = {
      name,
      index: this.#actions.length,
      bindings: UNCOMPILED,
      bound: [],
      buttons: [],
      live: false,
      deviceHeld: false,
      toggle: false,
      rawHeld: false,
      downs: 0,
      ups: 0,
      frame: newActionView(),
      tick: newActionView(),
      injection: { active: false, ticksLeft: 0 },
    };
    this.#actions.push(action);
    this.#actionsByName.set(name, action);
  }

  #addAxis(name: string, dimension: "1d" | "2d"): void {
    const axis: AxisSlot = {
      name,
      dimension,
      bindings: UNCOMPILED,
      sources: [],
      live: false,
      frame: { x: 0, y: 0 },
      tick: { x: 0, y: 0 },
      injection: { active: false, ticksLeft: 0 },
      injected: new Float64Array(2),
      scale: new Float64Array([1]),
    };
    this.#axes.push(axis);
    this.#axesByName.set(name, axis);
  }
}

/** Validate `options.ticks`: undefined means "until release()/clear()". TAE3005 otherwise. */
function injectTicks(options: InjectOptions | undefined, where: string): number {
  const ticks = options?.ticks;
  if (ticks === undefined) return Infinity;
  if (Number.isSafeInteger(ticks) && ticks >= 0) return ticks;
  throw inputErrors.invalidInputOption({
    option: where,
    value: describeValue(ticks),
    expected: "a non-negative safe integer number of Ticks",
  });
}
