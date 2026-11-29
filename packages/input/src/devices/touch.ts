/**
 * Touch adapter (INP-03): Touch.Stick (drag starting in the left half), Touch.Drag (right half) and
 * Touch.Pinch. No top-level DOM access.
 *
 * It reads touch pointers (`pointerType === "touch"`) on the canvas:
 *
 * - **Touch.Stick:** the first touch that starts in the left half of the canvas is a virtual stick
 *   centred where it started. Its value is the offset divided by {@link TOUCH_STICK_RADIUS} px
 *   (y+ = up), with the radial deadzone, length at most 1.
 * - **Touch.Drag:** the first touch that starts in the right half reports its movement in pixels per
 *   Frame (y+ = up).
 * - **Touch.Pinch:** a second touch in the right half while dragging turns the two into a pinch: the
 *   change of their distance, in steps of {@link TOUCH_PINCH_STEP} px, positive when they spread
 *   (zoom in). Lifting one finger hands the drag back to the other.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";
import type { InputRuntime } from "../input_runtime.ts";
import type { DeviceTargets } from "./device_targets.ts";
import { applyRadialDeadzone } from "./radial_deadzone.ts";

/** Touch.Stick full tilt, in CSS pixels from where the touch started. */
export const TOUCH_STICK_RADIUS = 60;
/** Touch.Pinch reports 1 per this many pixels of finger distance change. */
export const TOUCH_PINCH_STEP = 100;

/** The part of a PointerEvent the touch adapter reads. */
interface TouchPointerEventLike {
  readonly pointerType?: string;
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
  preventDefault(): void;
}

/** Touch adapter options. */
export interface TouchAdapterOptions {
  readonly deadzone: number;
  /** Called when the stick moves, starts (active) or ends, with its current value (touch controls draw it). */
  readonly onStick?: (x: number, y: number, active: boolean) => void;
}

const NONE = -1;

/** Listen for touch pointers on `target` (the canvas). Returns the detach function. */
export function attachTouch(
  input: InputRuntime,
  target: DeviceTargets["pointer"],
  options: TouchAdapterOptions,
): () => void {
  const stickValue: Vec2 = { x: 0, y: 0 };
  let stickId = NONE;
  let stickOriginX = 0;
  let stickOriginY = 0;
  let dragId = NONE;
  let dragX = 0;
  let dragY = 0;
  // Pinch: two pointers with their last positions and the distance between them.
  let pinchA = NONE;
  let pinchB = NONE;
  let pinchAX = 0;
  let pinchAY = 0;
  let pinchBX = 0;
  let pinchBY = 0;
  let pinchDistance = 0;

  // The canvas rect is read once per pointerdown, not per pointermove: every value derives from
  // offsets within one gesture, and reading the rect after the touch controls wrote styles would
  // force a synchronous layout on every move event.
  let rectLeft = 0;
  let rectTop = 0;
  let rectWidth = 0;
  const measure = (): void => {
    const rect = target.getBoundingClientRect();
    rectLeft = rect.left;
    rectTop = rect.top;
    rectWidth = rect.width;
  };
  const local = (event: TouchPointerEventLike, out: Vec2): void => {
    out.x = event.clientX - rectLeft;
    out.y = event.clientY - rectTop;
  };
  const position: Vec2 = { x: 0, y: 0 };

  const setStick = (x: number, y: number, active: boolean): void => {
    input.setVector("Touch.Stick", x, y);
    options.onStick?.(x, y, active);
  };
  const endStick = (): void => {
    stickId = NONE;
    setStick(0, 0, false);
  };

  const onPointerDown = (event: Event): void => {
    const touch = event as unknown as TouchPointerEventLike;
    if (touch.pointerType !== "touch") return;
    touch.preventDefault();
    input.noteDevice("touch");
    measure();
    local(touch, position);
    if (position.x < rectWidth / 2) {
      if (stickId !== NONE) return;
      stickId = touch.pointerId;
      stickOriginX = position.x;
      stickOriginY = position.y;
      setStick(0, 0, true);
      return;
    }
    if (pinchA !== NONE) return;
    if (dragId === NONE) {
      dragId = touch.pointerId;
      dragX = position.x;
      dragY = position.y;
      return;
    }
    pinchA = dragId;
    pinchAX = dragX;
    pinchAY = dragY;
    pinchB = touch.pointerId;
    pinchBX = position.x;
    pinchBY = position.y;
    pinchDistance = Math.hypot(pinchBX - pinchAX, pinchBY - pinchAY);
    dragId = NONE;
  };

  const onPointerMove = (event: Event): void => {
    const touch = event as unknown as TouchPointerEventLike;
    if (touch.pointerType !== "touch") return;
    const id = touch.pointerId;
    if (id !== stickId && id !== dragId && id !== pinchA && id !== pinchB) return;
    local(touch, position);
    if (id === stickId) {
      const x = (position.x - stickOriginX) / TOUCH_STICK_RADIUS;
      const y = -(position.y - stickOriginY) / TOUCH_STICK_RADIUS;
      applyRadialDeadzone(x, y, options.deadzone, stickValue);
      setStick(stickValue.x, stickValue.y, true);
      return;
    }
    if (id === dragId) {
      input.addDelta2d("Touch.Drag", position.x - dragX, -(position.y - dragY));
      dragX = position.x;
      dragY = position.y;
      return;
    }
    if (id === pinchA) {
      pinchAX = position.x;
      pinchAY = position.y;
    } else {
      pinchBX = position.x;
      pinchBY = position.y;
    }
    const distance = Math.hypot(pinchBX - pinchAX, pinchBY - pinchAY);
    input.addDelta1d("Touch.Pinch", (distance - pinchDistance) / TOUCH_PINCH_STEP);
    pinchDistance = distance;
  };

  const onPointerEnd = (event: Event): void => {
    const touch = event as unknown as TouchPointerEventLike;
    if (touch.pointerType !== "touch") return;
    const id = touch.pointerId;
    if (id === stickId) {
      endStick();
    } else if (id === dragId) {
      dragId = NONE;
    } else if (id === pinchA || id === pinchB) {
      // The remaining finger keeps dragging from where it is.
      const keepA = id === pinchB;
      dragId = keepA ? pinchA : pinchB;
      dragX = keepA ? pinchAX : pinchBX;
      dragY = keepA ? pinchAY : pinchBY;
      pinchA = NONE;
      pinchB = NONE;
    }
  };

  // Without touch-action: none the browser would scroll and zoom the page instead.
  const style = (target as { style?: { touchAction?: string } }).style;
  const previousTouchAction = style?.touchAction;
  if (style !== undefined) style.touchAction = "none";

  target.addEventListener("pointerdown", onPointerDown);
  target.addEventListener("pointermove", onPointerMove);
  target.addEventListener("pointerup", onPointerEnd);
  target.addEventListener("pointercancel", onPointerEnd);
  return () => {
    target.removeEventListener("pointerdown", onPointerDown);
    target.removeEventListener("pointermove", onPointerMove);
    target.removeEventListener("pointerup", onPointerEnd);
    target.removeEventListener("pointercancel", onPointerEnd);
    if (style !== undefined) style.touchAction = previousTouchAction ?? "";
    if (stickId !== NONE) endStick();
    dragId = pinchA = pinchB = NONE;
  };
}
