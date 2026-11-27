/**
 * Reading and injecting input (INP-04): the `input` Resource and its injection methods.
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
 * @module
 */

import type { Phase, Vec2, World } from "@toyart/core";
import { didYouMean } from "@toyart/core";
import { describeValue } from "./bindings.ts";
import type { Binding } from "./bindings.ts";
import { inputErrors } from "./input_errors.ts";
import type { ActionName, AxisName, AxisValue } from "./input_names.ts";
import type { ResolvedInputOptions } from "./resolve_input_options.ts";

/**
 * Resource "input" (ResourceTypes.input = Input). What Systems read; gameplay never sees raw devices.
 * In Tick phases every method returns the values latched by `input.latch` for this Tick (so a
 * Tick's input is deterministic and replayable); in other phases, the values from `input.poll`.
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
  /** Device the Player used last (Glyphs, later). */
  readonly device: "keyboardMouse" | "gamepad" | "touch" | "none";
}
/** Options for injected input. */
export interface InjectOptions {
  /** Number of Ticks the injection lasts (counted from the next Tick). Omit: until release()/clear(). */
  readonly ticks?: number;
}
/** game.input: Input plus injection for tests, automation and AI agents. Injected values override devices while active. */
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

/** The device kinds `Input.device` reports. */
export type InputDevice = Input["device"];

/** Raw state of one button-like control (key, mouse button, gamepad button, touch button). */
interface ButtonSlot {
  readonly id: string;
  down: boolean;
  /** 0..1; digital controls use 0 or 1, triggers their analog value. */
  value: number;
  /** Actions bound to this control (their held state is recomputed when it changes). */
  readonly actions: ActionSlot[];
}

/** One view (Frame or Tick) of an Action. */
interface ActionView {
  held: boolean;
  pressed: boolean;
  released: boolean;
  value: number;
  /** The injection decided this view. */
  injected: boolean;
  /** Transition counters already accounted for by this view. */
  downsSeen: number;
  upsSeen: number;
}

/** An active injection. `ticksLeft` is Infinity for "until release()/clear()". */
interface Injection {
  active: boolean;
  ticksLeft: number;
}

interface ActionSlot {
  readonly name: string;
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
 * Analog control values live in one Float64Array (InputRuntime.#analog), addressed by index: a
 * continuous 2D control (stick, D-pad, touch stick) uses [x, y] at its index; a relative control
 * (mouse delta, wheel, touch drag, pinch) uses [frameX, frameY, tickX, tickY], 1D ones only the X
 * entries. Typed-array reads and writes never box doubles, which keeps poll and latch
 * allocation-free (PERF-05) whatever mix of Bindings an Axis has.
 */
const FRAME_X = 0;
const FRAME_Y = 1;
const TICK_X = 2;
const TICK_Y = 3;

/** A Binding compiled against the slots it reads. */
type AxisSource =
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

interface AxisSlot {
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
/** 1 / sqrt(2): key composites are normalized to length 1 on diagonals. */
const DIAGONAL = Math.SQRT1_2;

/** The part of the World the runtime reads (tests pass a plain object). */
export type PhaseSource = { readonly phase: Phase | null };

function isTickPhase(phase: Phase | null): boolean {
  return phase === "preTick" || phase === "tick" || phase === "postTick";
}

function newActionView(): ActionView {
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

/**
 * The `input` Resource value: implements {@link GameInput} for readers and injectors, and exposes
 * the device-facing methods adapters use (`setButton`, `setVector`, `addDelta2d`, ...) and the
 * System entry points (`pollFrame`, `latchTick`). Only `@toyart/input` uses those directly.
 */
export class InputRuntime implements GameInput {
  /** The validated options this runtime was built from (adapters read deadzone, pointerLock, ...). */
  readonly options: ResolvedInputOptions;
  readonly #world: PhaseSource;
  readonly #actions: ActionSlot[] = [];
  readonly #actionsByName = new Map<string, ActionSlot>();
  readonly #axes: AxisSlot[] = [];
  readonly #axesByName = new Map<string, AxisSlot>();
  readonly #buttons = new Map<string, ButtonSlot>();
  readonly #buttonList: ButtonSlot[] = [];
  /** Analog values: 2 entries per vector control, then 4 per delta control. */
  readonly #analog = new Float64Array(VECTOR_CONTROLS.length * 2 + DELTA_CONTROLS.length * 4);
  /** Control id -> its index in #analog. */
  readonly #vectors = new Map<string, number>();
  readonly #deltas = new Map<string, number>();
  /** Index of the first delta entry in #analog. */
  readonly #deltaStart = VECTOR_CONTROLS.length * 2;
  readonly #pollers: (() => void)[] = [];
  #device: InputDevice = "none";

  constructor(world: PhaseSource, options: ResolvedInputOptions) {
    this.#world = world;
    this.options = options;
    VECTOR_CONTROLS.forEach((id, i) => this.#vectors.set(id, i * 2));
    DELTA_CONTROLS.forEach((id, i) => this.#deltas.set(id, this.#deltaStart + i * 4));
    for (const action of options.actions) this.#addAction(action.name, action.bindings);
    for (const axis of options.axes) this.#addAxis(axis.name, axis.dimension, axis.bindings);
  }

  // ---------------------------------------------------------------- Input (reading)

  /** Device the Player used last. */
  get device(): InputDevice {
    return this.#device;
  }

  pressed(action: ActionName): boolean {
    return this.#actionView(action).pressed;
  }

  released(action: ActionName): boolean {
    return this.#actionView(action).released;
  }

  held(action: ActionName): boolean {
    return this.#actionView(action).held;
  }

  value(action: ActionName): number {
    return this.#actionView(action).value;
  }

  axis<K extends AxisName>(name: K): Readonly<AxisValue<K>> {
    const slot = this.#axis(name);
    const view = isTickPhase(this.#world.phase) ? slot.tick : slot.frame;
    const value: number | Vec2 = slot.dimension === "1d" ? view.x : view;
    return value as unknown as Readonly<AxisValue<K>>;
  }

  // ---------------------------------------------------------------- GameInput (injection)

  press(action: ActionName, options?: InjectOptions): void {
    const slot = this.#action(action);
    start(slot.injection, injectTicks(options, `press("${action}", { ticks })`));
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
      start(slot.injection, ticks);
      return;
    }
    if (typeof untyped !== "number" || !Number.isFinite(untyped)) {
      throw inputErrors.invalidAxisValue({ axis, dimension: "1d", value: describeValue(value) });
    }
    const ticks = injectTicks(options, `setAxis("${axis}", value, { ticks })`);
    slot.injected[0] = untyped;
    slot.injected[1] = 0;
    start(slot.injection, ticks);
  }

  clear(): void {
    for (const action of this.#actions) action.injection.active = false;
    for (const axis of this.#axes) axis.injection.active = false;
  }

  // ---------------------------------------------------------------- Systems

  /**
   * `input.poll` (phase `input`): runs the device pollers (gamepads), then computes the Frame view:
   * Frame edges from the transitions since the previous poll, current values, active injections.
   */
  pollFrame(): void {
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
   * the previous latch and advances injection Tick counters.
   */
  latchTick(): void {
    for (let i = 0; i < this.#actions.length; i++) {
      const action = this.#actions[i];
      updateActionView(action, action.tick, consumeTick(action.injection));
    }
    const analog = this.#analog;
    for (let i = 0; i < this.#axes.length; i++) {
      const axis = this.#axes[i];
      updateAxisView(axis, axis.tick, consumeTick(axis.injection), true, analog);
    }
    for (let i = this.#deltaStart; i < analog.length; i += 4) {
      analog[i + TICK_X] = 0;
      analog[i + TICK_Y] = 0;
    }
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

  /** Remember the device the Player used last. */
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

  #actionView(name: string): ActionView {
    const slot = this.#action(name);
    return isTickPhase(this.#world.phase) ? slot.tick : slot.frame;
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

function start(injection: Injection, ticks: number): void {
  injection.ticksLeft = ticks;
  injection.active = ticks > 0;
}

/** Tick view: is the injection active for this Tick? Counts the Tick and ends it after the last. */
function consumeTick(injection: Injection): boolean {
  if (!injection.active) return false;
  injection.ticksLeft -= 1;
  if (injection.ticksLeft <= 0) injection.active = false;
  return true;
}

function refreshDeviceHeld(action: ActionSlot): void {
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
 * - the injection just ended: back to the device, released unless the device holds it;
 * - devices only: edges from the transitions counted since this view last looked.
 */
function updateActionView(action: ActionSlot, view: ActionView, injectedNow: boolean): void {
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

/** Advance one view of an Axis: the injected value, or the largest-magnitude Binding. */
function updateAxisView(
  axis: AxisSlot,
  view: Vec2,
  injectedNow: boolean,
  tick: boolean,
  analog: Float64Array,
): void {
  if (injectedNow) {
    view.x = axis.injected[0];
    view.y = axis.injected[1];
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
  view.x = bestX;
  view.y = axis.dimension === "1d" ? 0 : bestY;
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
