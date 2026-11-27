/**
 * Mouse adapter (INP-01): buttons, wheel, movement delta and optional pointer lock. No top-level
 * DOM access: it listens on DeviceTargets so tests can pass fakes.
 *
 * - Buttons come from `PointerEvent.buttons` on every pointer event, so chorded presses (a second
 *   button while the first is down fires only `pointermove`) are never missed.
 * - `Mouse.Delta` is `movementX`/`movementY` in pixels with y+ = up; it also works under pointer lock.
 * - `Mouse.Wheel` is in notches, positive when the wheel turns away from the Player (zoom in).
 *
 * @module
 */

import type { InputRuntime } from "../input_state.ts";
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
}

/** `PointerEvent.buttons` bits -> button ids. */
const BUTTON_BITS: readonly (readonly [number, string])[] = [
  [1, "Mouse.Left"],
  [2, "Mouse.Right"],
  [4, "Mouse.Middle"],
];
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
  const onPointerDown = (event: Event): void => {
    const pointer = event as unknown as MousePointerEventLike;
    if (pointer.pointerType === "touch") return;
    input.noteDevice("keyboardMouse");
    applyButtons(pointer.buttons);
    if (options.pointerLock === "onClick") target.requestPointerLock?.();
  };
  const onPointerMove = (event: Event): void => {
    const pointer = event as unknown as MousePointerEventLike;
    if (pointer.pointerType === "touch") return;
    applyButtons(pointer.buttons);
    const dx = pointer.movementX ?? 0;
    const dy = pointer.movementY ?? 0;
    if (dx !== 0 || dy !== 0) {
      input.noteDevice("keyboardMouse");
      input.addDelta2d("Mouse.Delta", dx, -dy);
    }
  };
  const onPointerUp = (event: Event): void => {
    const pointer = event as unknown as MousePointerEventLike;
    if (pointer.pointerType === "touch") return;
    applyButtons(pointer.buttons);
  };
  const onWheel = (event: Event): void => {
    const wheel = event as unknown as WheelEventLike;
    wheel.preventDefault();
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
    target.removeEventListener("pointerdown", onPointerDown);
    target.removeEventListener("pointermove", onPointerMove);
    target.removeEventListener("pointerup", onPointerUp);
    target.removeEventListener("pointercancel", onPointerUp);
    target.removeEventListener("wheel", onWheel);
    target.removeEventListener("contextmenu", onContextMenu);
    applyButtons(0);
  };
}
