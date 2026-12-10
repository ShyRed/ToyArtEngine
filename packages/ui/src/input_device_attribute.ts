/**
 * The input device attribute (UI-22, M22 contract §13.4): the Overlay root carries
 * `data-toy-input="<InputDevice>"`, the device of the last input event, so the focus ring CSS can
 * show the ring on every focused control while the Player uses a keyboard or a gamepad and only
 * on `:focus-visible` otherwise.
 *
 * Keyboard and pointer devices come from DOM events on the Game's container (capture phase, so a
 * handler that stops propagation does not hide them); a gamepad has no DOM events, so the Screens
 * part reports the Active Device of the Menu Input once per Frame ({@link
 * InputDeviceAttribute.noteActiveDevice}). The attribute is written only when it changes.
 *
 * @module
 */

import type { UiBaseElement, UiElement } from "./dom/ui_dom.ts";

/** The kind of device the Player used last, as the focus ring reads it. */
export type InputDevice = "keyboard" | "gamepad" | "pointer" | "touch";

/** The attribute on the Overlay root. */
export const INPUT_DEVICE_ATTRIBUTE = "data-toy-input";

/** The value before any input event. */
export const INITIAL_INPUT_DEVICE: InputDevice = "pointer";

/** The DOM events the attribute listens to on the Game's container. */
const EVENTS = ["keydown", "pointerdown"] as const;

/** The device of a DOM input event, or null for an event that names none. */
export function inputDeviceOfEvent(
  event: { readonly type: string; readonly pointerType?: unknown },
): InputDevice | null {
  if (event.type === "keydown") return "keyboard";
  if (event.type !== "pointerdown") return null;
  return event.pointerType === "touch" ? "touch" : "pointer";
}

/** The device of an Input's Active Device change, or null when DOM events tell it better. */
export function inputDeviceOfActiveDevice(device: string): InputDevice | null {
  // keyboardMouse is both keyboard and pointer: the DOM event of that change decides.
  return device === "gamepad" ? "gamepad" : device === "touch" ? "touch" : null;
}

/** Writes `data-toy-input` on one Overlay root (see the module doc). */
export class InputDeviceAttribute {
  readonly #root: UiElement;
  readonly #container: UiBaseElement;
  #device: InputDevice;
  #activeDevice = "";
  readonly #onEvent = (event: Event) => {
    const device = inputDeviceOfEvent(event as { type: string; pointerType?: unknown });
    if (device !== null) this.note(device);
  };

  /** Writes the initial value on `root` and listens on `container` (the root or its parent). */
  constructor(root: UiElement, container: UiBaseElement) {
    this.#root = root;
    this.#container = container;
    this.#device = INITIAL_INPUT_DEVICE;
    root.setAttribute(INPUT_DEVICE_ATTRIBUTE, this.#device);
    for (const type of EVENTS) container.addEventListener(type, this.#onEvent, true);
  }

  /** The device of the last input event. */
  get device(): InputDevice {
    return this.#device;
  }

  /** Records `device` as the last one used (writes the attribute when it changed). */
  note(device: InputDevice): void {
    if (device === this.#device) return;
    this.#device = device;
    this.#root.setAttribute(INPUT_DEVICE_ATTRIBUTE, device);
  }

  /**
   * Once per Frame: the Menu Input's Active Device (`input.device`). A change to the gamepad or
   * touch is noted; allocation-free when nothing changed.
   */
  noteActiveDevice(device: string): void {
    if (device === this.#activeDevice) return;
    this.#activeDevice = device;
    const mapped = inputDeviceOfActiveDevice(device);
    if (mapped !== null) this.note(mapped);
  }

  /** Stops listening and removes the attribute. */
  dispose(): void {
    for (const type of EVENTS) this.#container.removeEventListener(type, this.#onEvent, true);
    this.#root.removeAttribute(INPUT_DEVICE_ATTRIBUTE);
  }
}
