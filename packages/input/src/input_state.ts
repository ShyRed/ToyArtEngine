/**
 * The types of the `input` Resource (INP-04, INP-05, INP-12; M05 §8): {@link Input} (what
 * Systems read), {@link GameInput} (plus injection, recording and replay) and the small types the
 * runtime and the adapters share.
 *
 * The implementation is {@link InputRuntime} in `input_runtime.ts`; the device-facing raw state
 * is in `input_runtime_devices.ts` (the three files were split from one without behaviour change
 * in M05). Reads pick the Frame or the Tick view from `world.phase`, so a Tick's input is
 * deterministic and replayable while frame-phase code still sees the freshest values.
 *
 * @module
 */

import type { FrameTime, Phase, World } from "@toyart/core";
import type { Binding, BindingDeviceKind } from "./bindings.ts";
import type { BindingContexts } from "./contexts/binding_contexts.ts";
import type { BindingsControl } from "./bindings/bindings_control.ts";
import type { CaptureOptions } from "./bindings/capture.ts";
import type { ActionName, AxisName, AxisValue } from "./input_names.ts";
import type { InputRecording } from "./recording/input_recording.ts";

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
  /** The Active Device: the device the Player used last (Glyphs, hints). Frame-current: Tick Systems read `tickDevice`. */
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
  /**
   * The Binding Context stack (M05 §8.3): push a context to route controls to its Actions; every
   * Action that loses its context is released and held controls are suppressed until they go up.
   */
  readonly contexts: BindingContexts;
  /** Rebinding, Binding Presets, conflicts and Glyph lookup (M05 §8.4). */
  readonly bindings: BindingsControl;
  /** INP-13 and window blur: release every Action, suppress every held control. TAE3017 inside Ticks. */
  releaseAll(): void;
  /** The next control the Player presses (M05 §8.6); null when cancelled. */
  captureNext(options?: CaptureOptions): Promise<Binding | null>;
  /** Increments whenever `device` (the Active Device) changes. Glyph and hint selectors read it. */
  readonly deviceVersion: number;
  /**
   * The device assumed while `device` is "none" (no input yet): "touch" while the M01 touch
   * controls are shown (touchControls "on", or "auto" with `(pointer: coarse)`), else
   * "keyboardMouse". Set by attachDevices; headless Games: "keyboardMouse".
   */
  readonly defaultDevice: BindingDeviceKind;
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
  /**
   * Since M18 (§13.6): hold-to-toggle for the Game's `input.toggleActions`. While true a press of
   * such an Action flips its held state (pressed edge on the first press, released edge on the
   * second). Default false; the `holdToToggle` setting writes it.
   */
  toggleMode: boolean;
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

/** The part of the World the runtime reads (tests pass a plain object). */
export type PhaseSource = { readonly phase: Phase | null };

/**
 * The runtime class lives in `input_runtime.ts` (split without behaviour change, M05 contract §2);
 * re-exported as a type so existing imports of it from here keep working.
 */
export type { InputRuntime } from "./input_runtime.ts";
