/**
 * Reading and injecting input (INP-04, INP-05, INP-12): the `input` Resource and its injection,
 * modifier and recording methods.
 *
 * The Resource value is an {@link InputRuntime}. Device adapters write raw control state into it
 * (buttons, sticks, deltas); `input.poll` turns that into the Frame view and `input.latch` into the
 * Tick view. Reads pick the view from `world.phase`, so a Tick's input is deterministic and
 * replayable while frame-phase code still sees the freshest values.
 *
 * Edges are counted, not sampled: every down/up transition of an Action increments a counter at the
 * moment it happens, and each view compares the counters with the values it saw last time. A tap
 * that starts and ends between two Ticks therefore still reports `pressed` (and `released`) in the
 * next Tick, and a press is never reported twice.
 *
 * The slot model and view updates live in `input_slots.ts`, the modifier counters in
 * `action_timing.ts`, recording and replay in `recording/`; this file wires them into the latch.
 *
 * @module
 */

import type { FrameTime, Phase, Vec2, World } from "@toyart/core";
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
  type AxisSource,
  type ButtonSlot,
  consumeInjectionTick,
  FRAME_X,
  FRAME_Y,
  newActionView,
  refreshDeviceHeld,
  startInjection,
  TICK_X,
  TICK_Y,
  updateActionView,
  updateAxisView,
} from "./input_slots.ts";
import { findMetaProblems, type InputRecording } from "./recording/input_recording.ts";
import { InputRecorder } from "./recording/recorder.ts";
import { createReplayer, type InputReplayer } from "./recording/replayer.ts";
import type { ResolvedInputOptions } from "./resolve_input_options.ts";

/**
 * Resource "input" (ResourceTypes.input = Input). What Systems read; gameplay never sees raw devices.
 * In Tick phases every method returns the values latched by `input.latch` for this Tick (so a
 * Tick's input is deterministic and replayable); in other phases, the values from `input.poll`.
 * The modifiers (`pressedWithin` ... `chordPressed`) are always Tick-based: read from a frame
 * phase they report the last latched Tick.
 */
export interface Input {
  /** Went down since the previous Tick (in Tick phases) or the previous Frame (in other phases). Never missed, never doubled. */
  pressed(action: ActionName): boolean;
  /** Went up since the previous Tick / Frame. */
  released(action: ActionName): boolean;
  /** Down (Tick phases: at this Tick's latch). */
  held(action: ActionName): boolean;
  /** Analog strength 0..1 (triggers); 0 or 1 for digital controls. */
  value(action: ActionName): number;
  /** Axis value (Tick phases: latched for this Tick). 2D values have length <= 1. The returned Vec2 is reused: do not keep it. */
  axis<K extends AxisName>(name: K): Readonly<AxisValue<K>>;
  /** Device the Player used last (Glyphs, later). Frame-current: Tick Systems read `tickDevice`. */
  readonly device: "keyboardMouse" | "gamepad" | "touch" | "none";
  /** Pressed in this Tick or in the previous timer.windowTicks(seconds) Ticks, and not consumed since. Per-Action input buffering. */
  pressedWithin(action: ActionName, seconds: number): boolean;
  /** Seconds the Action has been held continuously, including this Tick; 0 when not held. */
  heldFor(action: ActionName): number;
  /** Released this Tick after being held at most tapSeconds (a one-Tick tap counts). */
  tapped(action: ActionName): boolean;
  /** A tap this Tick whose press came at most doubleTapSeconds after the previous tap's press. */
  doubleTapped(action: ActionName): boolean;
  /** True in the Tick the last of the Actions went down while the others are held (order-free chord). */
  chordPressed(a: ActionName, b: ActionName, c?: ActionName): boolean;
  /** Marks the current press as used: pressedWithin returns false until the next press. Tick phases only (TAE3009 elsewhere, because a frame-phase write would break replay). */
  consume(action: ActionName): void;
  /**
   * The device of this Tick: the value of `device` (Frame-current) captured by input.latch,
   * stable for the whole Tick, recorded and replayed with the Actions and Axes. "none" until a
   * device was used (always "none" headless unless a replay sets it). Tick Systems that scale
   * input by device (engine.cameraControl) read this, never `device`.
   */
  readonly tickDevice: InputDevice;
}
/** Options for injected input. */
export interface InjectOptions {
  /** Number of Ticks the injection lasts (counted from the next Tick). Omit: until release()/clear(). */
  readonly ticks?: number;
}
/** game.input: Input plus injection, recording and replay for tests, automation and AI agents. Injected values override devices while active. */
export interface GameInput extends Input {
  /**
   * Hold an Action down from the next Tick, for `options.ticks` Ticks or until release()/clear().
   * While held it reads as held whatever the devices do; `pressed` fires once when it starts.
   * Pressing again restarts the count. Unknown names throw TAE3001, bad `ticks` TAE3005.
   */
  press(action: ActionName, options?: InjectOptions): void;
  /**
   * End the Action's injection now, also one started with `{ ticks }`; device input counts again
   * (a still-held key keeps it held). Does nothing when it is not injected.
   */
  release(action: ActionName): void;
  /**
   * Set an Axis from the next Tick, for `options.ticks` Ticks or until clear(). While active the
   * value **replaces** device input for that Axis (it is not added). 2D values are `{ x, y }`;
   * invalid values throw TAE3004, bad `ticks` TAE3005.
   */
  setAxis<K extends AxisName>(axis: K, value: AxisValue<K>, options?: InjectOptions): void;
  /** End every Action and Axis injection; devices count again. */
  clear(): void;
  /** Start recording from the next latch (Tick 0 of the recording). TAE3007 while recording or replaying. */
  startRecording(meta?: InputRecording["meta"]): void;
  /** Stop and return the recording (JSON-safe). TAE3007 when not recording. */
  stopRecording(): InputRecording;
  /**
   * Replay from the next latch: for recording.ticks Ticks every Action and Axis of the recording takes
   * its recorded latched value, overriding devices and injections; then input reverts to devices.
   * Names unknown to this Game, or a tickRate different from the Game's: TAE3006. TAE3007 while recording.
   */
  replay(recording: InputRecording): void;
  /** True while a replay runs. */
  readonly replaying: boolean;
  /** End a replay early. */
  stopReplay(): void;
}

/**
 * The Resource "input" object with its injection methods. The Resource value is the GameInput
 * implementation; ResourceTypes types it as `Input` so Systems cannot inject. Used by engine for
 * `game.input` and automation; not re-exported to game code. TAE1202 if the input Plugin is missing.
 */
export function getGameInput(world: World): GameInput {
  return world.resource("input") as GameInput;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    input: Input;
  }
}

/** The device kinds `Input.device` and `Input.tickDevice` report. */
export type InputDevice = Input["device"];

/** The clock the runtime reads at each latch (the `time` Resource; tests pass a fake). */
export type InputClock = FrameTime & { readonly tickRate: number };

/** Continuous 2D controls written by the gamepad and touch adapters. */
export type VectorControl =
  | "Gamepad.LeftStick"
  | "Gamepad.RightStick"
  | "Gamepad.DPad"
  | "Touch.Stick";
/** Relative 2D controls (pixels per Frame, y+ = up). */
export type Delta2dControl = "Mouse.Delta" | "Touch.Drag";
/** Relative 1D controls (wheel notches, pinch steps; positive = zoom in). */
export type Delta1dControl = "Mouse.Wheel" | "Touch.Pinch";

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
const KEY_COMPOSITES: Readonly<Record<string, readonly [string, string, string, string]>> = {
  // up, down, left, right
  "WASD": ["KeyW", "KeyS", "KeyA", "KeyD"],
  "Arrows": ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
};

/** The part of the World the runtime reads (tests pass a plain object). */
export type PhaseSource = { readonly phase: Phase | null };

function isTickPhase(phase: Phase | null): boolean {
  return phase === "preTick" || phase === "tick" || phase === "postTick";
}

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
  readonly #buttons = new Map<string, ButtonSlot>();
  readonly #buttonList: ButtonSlot[] = [];
  /** Analog values: 2 entries per vector control, then 4 per delta control (input_slots.ts). */
  readonly #analog = new Float64Array(VECTOR_CONTROLS.length * 2 + DELTA_CONTROLS.length * 4);
  /** Control id -> its index in #analog. */
  readonly #vectors = new Map<string, number>();
  readonly #deltas = new Map<string, number>();
  /** Index of the first delta entry in #analog. */
  readonly #deltaStart = VECTOR_CONTROLS.length * 2;
  readonly #pollers: (() => void)[] = [];
  readonly #timing: ActionTiming;
  #device: InputDevice = "none";
  #tickDevice: InputDevice = "none";
  /** time.tick of the latest latch (modifiers compare against it). */
  #latchedTick = 0;
  #recorder: InputRecorder | null = null;
  #replayer: InputReplayer | null = null;

  constructor(world: PhaseSource, options: ResolvedInputOptions, clock: InputClock) {
    this.#world = world;
    this.#clock = clock;
    this.options = options;
    VECTOR_CONTROLS.forEach((id, i) => this.#vectors.set(id, i * 2));
    DELTA_CONTROLS.forEach((id, i) => this.#deltas.set(id, this.#deltaStart + i * 4));
    for (const action of options.actions) this.#addAction(action.name, action.bindings);
    for (const axis of options.axes) this.#addAxis(axis.name, axis.dimension, axis.bindings);
    this.#timing = new ActionTiming(this.#actions.length);
  }

  // ---------------------------------------------------------------- Input (reading)

  /** Device the Player used last (Frame-current). */
  get device(): InputDevice {
    return this.#device;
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

  // ---------------------------------------------------------------- GameInput (recording, replay)

  /** True while a replay runs. */
  get replaying(): boolean {
    return this.#replayer !== null;
  }

  startRecording(meta: InputRecording["meta"] = {}): void {
    this.#assertIdle("input.startRecording()");
    const problems = findMetaProblems(meta);
    if (problems.length > 0) {
      throw inputErrors.invalidInputRecording({ site: "input.startRecording(meta)" }, problems);
    }
    this.#recorder = new InputRecorder(this.#actions, this.#axes, this.#clock.tickRate, meta);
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
    return recorder.finish();
  }

  replay(recording: InputRecording): void {
    this.#assertIdle("input.replay()");
    const replayer = createReplayer(recording, {
      actionsByName: this.#actionsByName,
      axesByName: this.#axesByName,
      tickRate: this.#clock.tickRate,
    });
    this.#replayer = replayer.finished ? null : replayer;
  }

  stopReplay(): void {
    this.#replayer = null;
  }

  // ---------------------------------------------------------------- Systems

  /**
   * `input.poll` (phase `input`): runs the device pollers (gamepads), then computes the Frame view:
   * Frame edges from the transitions since the previous poll, current values, active injections.
   */
  pollFrame(): void {
    this.#latchesBeforeFrame = this.#latches;
    for (let i = 0; i < this.#pollers.length; i++) this.#pollers[i]();
    for (let i = 0; i < this.#actions.length; i++) {
      const action = this.#actions[i];
      updateActionView(action, action.frame, action.injection.active);
    }
    const analog = this.#analog;
    for (let i = 0; i < this.#axes.length; i++) {
      const axis = this.#axes[i];
      updateAxisView(axis, axis.frame, axis.injection.active, false, analog);
    }
    for (let i = this.#deltaStart; i < analog.length; i += 4) {
      analog[i + FRAME_X] = 0;
      analog[i + FRAME_Y] = 0;
    }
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
    const analog = this.#analog;
    for (let i = 0; i < this.#axes.length; i++) {
      const axis = this.#axes[i];
      updateAxisView(axis, axis.tick, consumeInjectionTick(axis.injection), true, analog);
    }
    for (let i = this.#deltaStart; i < analog.length; i += 4) {
      analog[i + TICK_X] = 0;
      analog[i + TICK_Y] = 0;
    }
    const replayer = this.#replayer;
    if (replayer !== null) {
      this.#tickDevice = replayer.apply();
      if (replayer.finished) this.#replayer = null;
    } else {
      this.#tickDevice = this.#device;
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
    return this.#buttons.has(id);
  }

  /**
   * Report a button's state. Unbound ids are ignored. `value` defaults to 1 when down and 0 when
   * up (triggers pass their analog value). Action transitions are counted immediately.
   */
  setButton(id: string, down: boolean, value: number = down ? 1 : 0): void {
    const slot = this.#buttons.get(id);
    if (slot === undefined) return;
    slot.value = value;
    if (slot.down === down) return;
    slot.down = down;
    for (let i = 0; i < slot.actions.length; i++) refreshDeviceHeld(slot.actions[i]);
  }

  /** True while the button is reported down by its device. */
  isButtonDown(id: string): boolean {
    return this.#buttons.get(id)?.down ?? false;
  }

  /** Report a continuous 2D control (already deadzoned and clamped by the adapter). */
  setVector(id: VectorControl, x: number, y: number): void {
    const index = this.#vectors.get(id)!;
    this.#analog[index] = x;
    this.#analog[index + 1] = y;
  }

  /** Add a relative 2D movement (pixels, y+ = up) to both views' accumulators. */
  addDelta2d(id: Delta2dControl, dx: number, dy: number): void {
    const index = this.#deltas.get(id)!;
    this.#analog[index + FRAME_X] += dx;
    this.#analog[index + FRAME_Y] += dy;
    this.#analog[index + TICK_X] += dx;
    this.#analog[index + TICK_Y] += dy;
  }

  /** Add a relative 1D movement (positive = up / zoom in) to both views' accumulators. */
  addDelta1d(id: Delta1dControl, delta: number): void {
    const index = this.#deltas.get(id)!;
    this.#analog[index + FRAME_X] += delta;
    this.#analog[index + TICK_X] += delta;
  }

  /** Remember the device the Player used last (`tickDevice` picks it up at the next latch). */
  noteDevice(device: Exclude<InputDevice, "none">): void {
    this.#device = device;
  }

  /** Release every button except gamepad buttons (window blur; gamepads are re-polled each Frame). */
  releaseNonGamepadButtons(): void {
    for (const slot of this.#buttonList) {
      if (!slot.id.startsWith("Gamepad.")) this.setButton(slot.id, false);
    }
  }

  /** Release every button and zero every continuous control (devices detached). */
  resetDevices(): void {
    for (const slot of this.#buttonList) this.setButton(slot.id, false);
    this.#analog.fill(0, 0, this.#deltaStart);
  }

  /** Run `poll` at the start of every `input.poll` (gamepads). Returns the remover. */
  addPoller(poll: () => void): () => void {
    this.#pollers.push(poll);
    return () => {
      const index = this.#pollers.indexOf(poll);
      if (index >= 0) this.#pollers.splice(index, 1);
    };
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

  #button(id: string): ButtonSlot {
    let slot = this.#buttons.get(id);
    if (slot === undefined) {
      slot = { id, down: false, value: 0, actions: [] };
      this.#buttons.set(id, slot);
      this.#buttonList.push(slot);
    }
    return slot;
  }

  #addAction(name: string, bindings: readonly Binding[]): void {
    const action: ActionSlot = {
      name,
      index: this.#actions.length,
      buttons: [],
      deviceHeld: false,
      downs: 0,
      ups: 0,
      frame: newActionView(),
      tick: newActionView(),
      injection: { active: false, ticksLeft: 0 },
    };
    for (const binding of bindings) {
      // Resolved options only contain button Bindings for Actions, and those are strings.
      const button = this.#button(binding as string);
      if (!action.buttons.includes(button)) action.buttons.push(button);
      if (!button.actions.includes(action)) button.actions.push(action);
    }
    this.#actions.push(action);
    this.#actionsByName.set(name, action);
  }

  #addAxis(name: string, dimension: "1d" | "2d", bindings: readonly Binding[]): void {
    const sources = bindings.map((binding) => this.#compileAxisSource(binding));
    const axis: AxisSlot = {
      name,
      dimension,
      sources,
      frame: { x: 0, y: 0 },
      tick: { x: 0, y: 0 },
      injection: { active: false, ticksLeft: 0 },
      injected: new Float64Array(2),
    };
    this.#axes.push(axis);
    this.#axesByName.set(name, axis);
  }

  #compileAxisSource(binding: Binding): AxisSource {
    if (typeof binding === "object") {
      if (binding.composite === "2d") {
        return {
          kind: "keys2d",
          up: this.#button(binding.up),
          down: this.#button(binding.down),
          left: this.#button(binding.left),
          right: this.#button(binding.right),
        };
      }
      return {
        kind: "keys1d",
        negative: this.#button(binding.negative),
        positive: this.#button(binding.positive),
      };
    }
    const keys = KEY_COMPOSITES[binding];
    if (keys !== undefined) {
      return {
        kind: "keys2d",
        up: this.#button(keys[0]),
        down: this.#button(keys[1]),
        left: this.#button(keys[2]),
        right: this.#button(keys[3]),
      };
    }
    const vector = this.#vectors.get(binding);
    if (vector !== undefined) return { kind: "vector", index: vector };
    const delta = this.#deltas.get(binding)!;
    const is1d = binding === "Mouse.Wheel" || binding === "Touch.Pinch";
    return is1d ? { kind: "delta1d", index: delta } : { kind: "delta2d", index: delta };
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
