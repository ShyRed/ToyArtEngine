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
  /**
   * Since M05 (§8.7): this Game's modal and dev layers, which decide who owns a keydown. Absent:
   * the M01 rule everywhere (every form control owns its keys).
   */
  readonly keyboardScope?: KeyboardScope;
  /**
   * Since M05 (§8.7): the Overlay root. Pointer use there (a click or tap in a Screen, whose
   * backdrop hides the canvas) switches the Active Device like the canvas does; it drives no
   * control. Absent: only canvas pointer use switches it.
   */
  readonly uiPointer?: EventTargetLike;
}

/** Where this Game's menus and dev panels live (attachDevices option, set by engine glue; M05 §8.7). */
export interface KeyboardScope {
  /** The Game's `modal` layer, or null (headless, before attach). */
  readonly menuLayer: () => Element | null;
  /** The Game's `dev` layer, or null. */
  readonly devLayer: () => Element | null;
}

/** `input` types that are not text entry (they stay navigable by menu Actions inside a Screen). */
const NON_TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  "range",
  "checkbox",
  "radio",
  "color",
  "file",
  "button",
  "submit",
  "reset",
  "image",
  "hidden",
]);

/**
 * New in M05 (INP-13). True for text-entry elements: `textarea`, `select`, contentEditable, and
 * `input` without a type or of type text, search, email, url, tel, password, number, date, time,
 * datetime-local, month, week. Range, checkbox, radio, color, file and button inputs (button,
 * submit, reset, image) are NOT text entry.
 */
export function isTextEntryTarget(target: unknown): boolean {
  if (typeof target !== "object" || target === null) return false;
  const element = target as { tagName?: unknown; isContentEditable?: unknown; type?: unknown };
  if (element.isContentEditable === true) return true;
  const tag = typeof element.tagName === "string" ? element.tagName.toUpperCase() : "";
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  const type = typeof element.type === "string" ? element.type.toLowerCase() : "text";
  return !NON_TEXT_INPUT_TYPES.has(type);
}
