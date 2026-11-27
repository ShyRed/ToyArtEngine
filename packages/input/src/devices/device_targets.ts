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
}
