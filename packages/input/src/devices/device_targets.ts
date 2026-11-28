/**
 * The minimal DOM surface the device adapters use, so tests can pass fakes.
 *
 * @module
 */

/** The part of EventTarget the adapters use, so tests can pass fakes. */
export type EventTargetLike = Pick<EventTarget, "addEventListener" | "removeEventListener">;
/** The part of the Gamepad API the adapter reads (standard mapping). */
export interface GamepadLike {
  readonly connected: boolean;
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
  /** Dual-rumble actuator (Chromium); missing or null where the browser has none (ADR 0019). */
  readonly vibrationActuator?: {
    playEffect(
      type: "dual-rumble",
      params: {
        duration: number;
        strongMagnitude: number;
        weakMagnitude: number;
        startDelay?: number;
      },
    ): Promise<unknown>;
    reset?(): Promise<unknown>;
  } | null;
}
/** Where DOM devices listen. Engine builds it in start() (browser only). */
export interface DeviceTargets {
  /** keydown/keyup and blur (releases everything): `window`. */
  readonly keyboard: EventTargetLike;
  /** pointer*, wheel and contextmenu events: the canvas. */
  readonly pointer: EventTargetLike & {
    getBoundingClientRect(): { left: number; top: number; width: number; height: number };
    requestPointerLock?(): void;
  };
  /** Overlay root for on-screen touch controls; null disables them. */
  readonly overlay: HTMLElement | null;
  /** Polled by input.poll every Frame (hot-plug, up to 4 pads): `() => navigator.getGamepads()`. */
  readonly getGamepads: () => readonly (GamepadLike | null)[];
  /** Decides touchControls "auto": `matchMedia("(pointer: coarse)").matches`. */
  readonly isTouchDevice: boolean;
  /** navigator.vibrate bound to navigator; undefined where missing. */
  readonly vibrate?: (pattern: number) => boolean;
}
