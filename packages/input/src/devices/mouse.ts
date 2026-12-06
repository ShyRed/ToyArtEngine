/**
 * Mouse adapter (INP-01): buttons, wheel, movement delta and optional pointer lock. No top-level
 * DOM access: it listens on DeviceTargets so tests can pass fakes.
 *
 * - Buttons come from `PointerEvent.buttons` on every pointer event, so chorded presses (a second
 *   button while the first is down fires only `pointermove`) are never missed.
 * - `Mouse.Delta` is `movementX`/`movementY` in pixels with y+ = up; it also works under pointer lock.
 * - `Mouse.Wheel` is in notches, positive when the wheel turns away from the Player (zoom in).
 * - Active Device (INP-09, M05 §8.7): clicks and the wheel switch to "keyboardMouse" at once;
 *   motion only after {@link MOUSE_DEVICE_SWITCH_PX} px accumulated within one Frame, so a bumped
 *   desk does not flip a gamepad Player's Glyphs back to the keyboard.
 * - Pointer lock (`pointerLock: "onClick"`) is requested only while the `gameplay` Binding Context
 *   is active, so a click under or beside an open menu never re-locks the pointer.
 *
 * @module
 */

import type { InputRuntime } from "../input_runtime.ts";
import type { DeviceTargets } from "./device_targets.ts";

/** The part of a PointerEvent the mouse adapter reads. */
interface MousePointerEventLike {
  readonly pointerType?: string;
  readonly buttons: number;
  readonly movementX?: number;
  readonly movementY?: number;
}
/** The part of a WheelEvent the adapter reads. */
interface WheelEventLike {
  readonly deltaY: number;
  /** 0 pixels, 1 lines, 2 pages. */
  readonly deltaMode: number;
  preventDefault(): void;
}

/** Mouse adapter options (from the resolved InputOptions). */
export interface MouseAdapterOptions {
  readonly pointerLock: "off" | "onClick";
  /**
   * Whether this Input reads the mouse right now (M20 §3.3: only the Local Player with the whole
   * keyboard and mouse does). While false, buttons read up and motion and the wheel are dropped.
   * Default: always.
   */
  readonly accept?: () => boolean;
}

/** `PointerEvent.buttons` bits -> button ids. */
const BUTTON_BITS: readonly (readonly [number, string])[] = [
  [1, "Mouse.Left"],
  [2, "Mouse.Right"],
  [4, "Mouse.Middle"],
];
/** Accumulated mouse motion within one Frame (px) that switches the Active Device (TUNED). */
export const MOUSE_DEVICE_SWITCH_PX = 6;
/** Wheel units per notch, by deltaMode (pixels, lines, pages). */
const WHEEL_UNITS_PER_NOTCH = [100, 3, 1];

/** Wheel delta in notches, positive = away from the Player. */
export function wheelNotches(deltaY: number, deltaMode: number): number {
  const units = WHEEL_UNITS_PER_NOTCH[deltaMode] ?? 1;
  return -deltaY / units;
}

/**
 * Listen for mouse pointer events, wheel and contextmenu on `target` (the canvas). Touch pointers
 * are left to the touch adapter. Returns the detach function.
 */
export function attachMouse(
  input: InputRuntime,
  target: DeviceTargets["pointer"],
  options: MouseAdapterOptions,
): () => void {
  const applyButtons = (buttons: number): void => {
    for (const [bit, id] of BUTTON_BITS) input.setButton(id, (buttons & bit) !== 0);
  };
  // Motion accumulated since the last input.poll [x, y]; a typed array, so no boxing per event.
  const motion = new Float64Array(2);
  const removePoller = input.addPoller(() => {
    motion[0] = 0;
    motion[1] = 0;
  });
  const accept = options.accept;
  const accepted = (): boolean => accept === undefined || accept();
  const onPointerDown = (event: Event): void => {
    const pointer = event as unknown as MousePointerEventLike;
    if (pointer.pointerType === "touch" || !accepted()) return;
    input.noteDevice("keyboardMouse");
    applyButtons(pointer.buttons);
    if (options.pointerLock === "onClick" && input.contexts.isActive("gameplay")) {
      target.requestPointerLock?.();
    }
  };
  const onPointerMove = (event: Event): void => {
    const pointer = event as unknown as MousePointerEventLike;
    if (pointer.pointerType === "touch") return;
    if (!accepted()) {
      applyButtons(0);
      return;
    }
    applyButtons(pointer.buttons);
    const dx = pointer.movementX ?? 0;
    const dy = pointer.movementY ?? 0;
    if (dx !== 0 || dy !== 0) {
      input.addDelta2d("Mouse.Delta", dx, -dy);
      motion[0] += dx;
      motion[1] += dy;
      const limit = MOUSE_DEVICE_SWITCH_PX * MOUSE_DEVICE_SWITCH_PX;
      if (motion[0] * motion[0] + motion[1] * motion[1] >= limit) {
        input.noteDevice("keyboardMouse");
      }
    }
  };
  const onPointerUp = (event: Event): void => {
    const pointer = event as unknown as MousePointerEventLike;
    if (pointer.pointerType === "touch") return;
    applyButtons(accepted() ? pointer.buttons : 0);
  };
  const onWheel = (event: Event): void => {
    const wheel = event as unknown as WheelEventLike;
    wheel.preventDefault();
    if (!accepted()) return;
    input.noteDevice("keyboardMouse");
    input.addDelta1d("Mouse.Wheel", wheelNotches(wheel.deltaY, wheel.deltaMode));
  };
  const onContextMenu = (event: Event): void => {
    // The right button is a game control, not a browser menu.
    event.preventDefault();
  };
  target.addEventListener("pointerdown", onPointerDown);
  target.addEventListener("pointermove", onPointerMove);
  target.addEventListener("pointerup", onPointerUp);
  target.addEventListener("pointercancel", onPointerUp);
  target.addEventListener("wheel", onWheel, { passive: false });
  target.addEventListener("contextmenu", onContextMenu);
  return () => {
    removePoller();
    target.removeEventListener("pointerdown", onPointerDown);
    target.removeEventListener("pointermove", onPointerMove);
    target.removeEventListener("pointerup", onPointerUp);
    target.removeEventListener("pointercancel", onPointerUp);
    target.removeEventListener("wheel", onWheel);
    target.removeEventListener("contextmenu", onContextMenu);
    applyButtons(0);
  };
}
