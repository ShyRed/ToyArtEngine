/**
 * `input.captureNext()` (INP-07, M05 contract §8.6): the next control the Player presses, for
 * rebinding screens.
 *
 * While a capture waits, the `blocked` Binding Context is on the stack (no Action fires and every
 * control already down is suppressed). It resolves with the first control that goes down next:
 *
 * - any {@link KeyCode} (the keyboard adapter reports unbound keys too); modifiers (Shift, Control,
 *   Alt) resolve on their **keyup** when no other key went down in between. Since M08 (§16.1) a
 *   non-modifier key that goes down with modifiers held resolves the chord (`"Control+Shift+KeyZ"`,
 *   the modifiers from the event, else from the modifier keys this capture saw go down); an Alt+Tab
 *   binds nothing;
 * - any gamepad button id, including the D-pad arms and the left-stick half-axes;
 * - `Mouse.Left|Right|Middle` only for a mouse pointer down on `pointerTarget`.
 *
 * It resolves null (cancel) on a `cancel` control, a touch or pen pointer down, a pointer down
 * outside `pointerTarget`, window blur, a hidden page, the signal and the timeout (real time,
 * counted by `input.poll`, so no timer runs). The event that resolves or cancels a capture is
 * `preventDefault`ed by the adapter that reported it.
 *
 * @module
 */

import {
  type Binding,
  bindingDevice,
  describeValue,
  isKeyCode,
  parseBinding,
} from "../bindings.ts";
import type { EventTargetLike } from "../devices/device_targets.ts";
import { formatShortcut, modifierKeyBit } from "./shortcut.ts";
import { inputErrors } from "../input_errors.ts";

/** Options of captureNext. */
export interface CaptureOptions {
  /** Device kinds to accept. Default ["keyboardMouse", "gamepad"]; a rebinding cell passes its own kind only. */
  readonly devices?: readonly ("keyboardMouse" | "gamepad")[];
  /** Controls that cancel (resolve null). Default ["Escape", "Gamepad.Start"] (both already mean back). */
  readonly cancel?: readonly Binding[];
  /** The element whose pointer down captures a Mouse.* button (a rebinding cell). Absent: mouse buttons are not captured. */
  readonly pointerTarget?: EventTargetLike;
  /** Resolves null after this many seconds of real time. Default 8 (TUNED). */
  readonly timeoutSeconds?: number;
  readonly signal?: AbortSignal;
}

/** Default capture timeout in seconds of real time (TUNED). */
export const CAPTURE_TIMEOUT_SECONDS = 8;
/** Default cancel controls. */
const DEFAULT_CANCEL: readonly Binding[] = ["Escape", "Gamepad.Start"];
/** Modifier keys: they resolve on keyup, and only when no other key went down meanwhile. */
const MODIFIERS: ReadonlySet<string> = new Set([
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
]);
/** The modifier mask of the held modifier keys. */
function heldModifierMask(held: ReadonlySet<string>): number {
  let mask = 0;
  for (const code of held) mask |= modifierKeyBit(code);
  return mask;
}

/** `PointerEvent.button` -> mouse control. */
const MOUSE_BUTTONS: Readonly<Record<number, Binding>> = {
  0: "Mouse.Left",
  1: "Mouse.Middle",
  2: "Mouse.Right",
};

/** What captureNext needs from the input runtime (M05 §20.2 seams). */
export interface CaptureHost {
  assertRoutingChangeAllowed(operation: string): void;
  /** Starts the capture (TAE3013 while one is pending); `resolve` is called exactly once. */
  beginCapture(options: CaptureOptions, resolve: (binding: Binding | null) => void): void;
  cancelCapture(): void;
}

/** The part of a PointerEvent a capture reads. */
export interface CapturePointerEvent {
  readonly pointerType?: string;
  readonly button?: number;
  preventDefault?(): void;
}

/**
 * Starts a capture on `host`: TAE3017 inside Tick phases, TAE3005 for malformed options, TAE3002
 * for an unknown cancel control and TAE3013 while another capture is pending (all synchronous).
 */
export function captureNextControl(
  host: CaptureHost,
  options: CaptureOptions = {},
): Promise<Binding | null> {
  host.assertRoutingChangeAllowed("input.captureNext()");
  checkCaptureOptions(options);
  let resolve!: (binding: Binding | null) => void;
  const promise = new Promise<Binding | null>((done) => {
    resolve = done;
  });
  host.beginCapture(options, resolve);
  return promise;
}

function checkCaptureOptions(options: CaptureOptions): void {
  const timeout = options.timeoutSeconds;
  if (timeout !== undefined && !(typeof timeout === "number" && timeout > 0)) {
    throw inputErrors.invalidInputOption({
      option: "captureNext({ timeoutSeconds })",
      value: describeValue(timeout),
      expected: "a positive number of seconds",
    });
  }
  const devices: unknown = options.devices;
  if (
    devices !== undefined &&
    (!Array.isArray(devices) ||
      !devices.every((device) => device === "keyboardMouse" || device === "gamepad"))
  ) {
    throw inputErrors.invalidInputOption({
      option: "captureNext({ devices })",
      value: describeValue(devices),
      expected: 'a list of "keyboardMouse" and "gamepad"',
    });
  }
  for (const control of options.cancel ?? []) parseBinding(control);
}

/**
 * One pending capture: fed by the device adapters through the runtime, finished exactly once.
 * `finish` runs the end hook (releases `blocked`, clears the runtime's reference) before resolving.
 * An abort inside a Tick phase (where `blocked` may not be released, TAE3017) is only recorded;
 * the next `advance` (in `input.poll`) ends the capture, so the promise still settles.
 */
export class PendingCapture {
  readonly #options: CaptureOptions;
  readonly #resolve: (binding: Binding | null) => void;
  readonly #onEnd: () => void;
  readonly #canEndNow: () => boolean;
  readonly #accepts: ReadonlySet<string>;
  readonly #cancel: ReadonlySet<string>;
  readonly #timeout: number;
  #elapsed = 0;
  #pendingModifier: string | null = null;
  /** Modifier keys seen going down (and not up) during this capture. */
  readonly #heldModifiers = new Set<string>();
  #done = false;
  #abortRequested = false;
  readonly #onAbort = (): void => {
    if (this.#canEndNow()) this.finish(null);
    else this.#abortRequested = true;
  };
  readonly #onTargetPointerDown = (event: Event): void => {
    this.pointerDownOnTarget(event as unknown as CapturePointerEvent);
  };

  constructor(
    options: CaptureOptions,
    resolve: (binding: Binding | null) => void,
    onEnd: () => void,
    canEndNow: () => boolean = () => true,
  ) {
    this.#options = options;
    this.#resolve = resolve;
    this.#onEnd = onEnd;
    this.#canEndNow = canEndNow;
    this.#accepts = new Set(options.devices ?? ["keyboardMouse", "gamepad"]);
    this.#cancel = new Set((options.cancel ?? DEFAULT_CANCEL).map((control) => String(control)));
    this.#timeout = options.timeoutSeconds ?? CAPTURE_TIMEOUT_SECONDS;
    options.pointerTarget?.addEventListener("pointerdown", this.#onTargetPointerDown);
    options.signal?.addEventListener("abort", this.#onAbort);
    if (options.signal?.aborted === true) this.finish(null);
  }

  /** True once the capture resolved or was cancelled. */
  get done(): boolean {
    return this.#done;
  }

  /**
   * A key went down. `modifiers` is the event's modifier mask (`shortcut.ts` bits; absent: the
   * modifier keys this capture saw go down and not up). Returns true when the event resolved or
   * cancelled the capture.
   */
  keyDown(code: string, repeat: boolean, modifiers?: number): boolean {
    if (this.#done || repeat || !isKeyCode(code)) return false;
    if (this.#cancel.has(code)) return this.finish(null);
    if (!this.#accepts.has("keyboardMouse")) return false;
    if (MODIFIERS.has(code)) {
      this.#pendingModifier = code;
      this.#heldModifiers.add(code);
      return false;
    }
    const held = modifiers ?? heldModifierMask(this.#heldModifiers);
    return this.finish(held === 0 ? code : formatShortcut(held, code) as Binding);
  }

  /** A key went up: resolves a lone modifier. Returns true when it resolved the capture. */
  keyUp(code: string): boolean {
    this.#heldModifiers.delete(code);
    if (this.#done || this.#pendingModifier !== code) return false;
    return this.finish(code as Binding);
  }

  /** A gamepad button went down (a press edge seen by the poller). */
  gamepadButton(id: string): boolean {
    if (this.#done) return false;
    if (this.#cancel.has(id)) return this.finish(null);
    if (!this.#accepts.has("gamepad") || bindingDevice(id as Binding) !== "gamepad") return false;
    return this.finish(id as Binding);
  }

  /** A pointer down on `pointerTarget`: a mouse button resolves, touch and pen cancel. */
  pointerDownOnTarget(event: CapturePointerEvent): boolean {
    if (this.#done) return false;
    const mouse = MOUSE_BUTTONS[event.button ?? 0];
    const resolved = event.pointerType === "mouse" && mouse !== undefined &&
        this.#accepts.has("keyboardMouse")
      ? this.finish(mouse)
      : this.finish(null);
    event.preventDefault?.();
    return resolved;
  }

  /** A pointer down anywhere else (the window saw it after `pointerTarget` did not resolve): cancel. */
  pointerDownElsewhere(event: CapturePointerEvent): boolean {
    if (this.#done) return false;
    event.preventDefault?.();
    return this.finish(null);
  }

  /** Real time passed (seconds); cancels after the timeout or after an abort seen inside a Tick. */
  advance(realSeconds: number): void {
    if (this.#done) return;
    if (this.#abortRequested) {
      this.finish(null);
      return;
    }
    this.#elapsed += realSeconds;
    if (this.#elapsed >= this.#timeout) this.finish(null);
  }

  /** End the capture with `binding` (null: cancelled). Returns true (the event was used). */
  finish(binding: Binding | null): boolean {
    if (this.#done) return true;
    this.#done = true;
    this.#options.pointerTarget?.removeEventListener("pointerdown", this.#onTargetPointerDown);
    this.#options.signal?.removeEventListener("abort", this.#onAbort);
    this.#onEnd();
    this.#resolve(binding);
    return true;
  }
}
