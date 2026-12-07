/**
 * The canvas gestures of a Touch Layout (INP-03, INP-10, INP-16; M18 contract §12.1, §12.3,
 * §12.6): touch pointers that start on the canvas (not on a button) are matched against the
 * layout's floating stick regions, Look Zones and swipe zones, in that order.
 *
 * - **Stick** (`Touch.Stick`): a floating stick centres where the finger lands in its region; its
 *   value is the offset divided by the stick radius (y+ = up), with the radial deadzone, length at
 *   most 1; `axes: "horizontal"` zeroes y.
 * - **Look Zone:** the first finger drags (`Touch.Drag`, px per Frame, y+ = up); a second finger
 *   turns the two into a pinch (`Touch.Pinch`, 1 per {@link TOUCH_PINCH_STEP} px of distance
 *   change, positive when they spread). A finger lifted within `tapSeconds` after at most
 *   {@link TAP_MAX_TRAVEL_PX} of travel is a tap: `Touch.Tap` for one Frame and `onTap(x, y)`.
 * - **Swipe zone:** a swipe of at least {@link SWIPE_MIN_PX} within {@link SWIPE_MAX_SECONDS}
 *   presses `Touch.SwipeUp`/`Down`/`Left`/`Right` (the dominant direction) for one Frame.
 *
 * Positions are fractions of the canvas rectangle, read once per pointerdown. Pointer moves
 * allocate nothing.
 *
 * Internal module of the lazy `@toyart/input/touch` entry.
 *
 * @module
 */

import type { InputRuntime } from "../input_runtime.ts";
import type { DeviceTargets } from "../devices/device_targets.ts";
import { applyRadialDeadzone } from "../devices/radial_deadzone.ts";
import type { ResolvedTouchControl } from "./resolve_touch_layout.ts";

/** Touch.Pinch reports 1 per this many pixels of finger distance change. */
export const TOUCH_PINCH_STEP = 100;
/** Longest finger travel (px) that still counts as a tap. */
export const TAP_MAX_TRAVEL_PX = 12;
/** Shortest swipe (px). */
export const SWIPE_MIN_PX = 48;
/** Longest swipe (s). */
export const SWIPE_MAX_SECONDS = 0.3;

/** The one-Frame pulses the zones press. */
export type TouchPulse =
  | "Touch.Tap"
  | "Touch.SwipeUp"
  | "Touch.SwipeDown"
  | "Touch.SwipeLeft"
  | "Touch.SwipeRight";

const NONE = -1;

/** The part of a PointerEvent the zones read. */
interface ZonePointerEvent {
  readonly pointerType?: string;
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly timeStamp?: number;
  preventDefault(): void;
}

/** Gesture state of one canvas control (reused for the life of a layout). */
interface ZoneState {
  readonly control: ResolvedTouchControl;
  readonly index: number;
  pointer: number;
  /** Stick origin, or drag/swipe start (px from the canvas' top-left). */
  originX: number;
  originY: number;
  lastX: number;
  lastY: number;
  startMs: number;
  travel: number;
  swiped: boolean;
  pinch: number;
  pinchX: number;
  pinchY: number;
  pinchDistance: number;
}

/** What the zones tell the runtime. */
export interface TouchZoneHooks {
  /** A stick moved: its index in the layout, the canvas point it is centred on, and its value. */
  stick(
    index: number,
    active: boolean,
    originX: number,
    originY: number,
    x: number,
    y: number,
  ): void;
  pulse(binding: TouchPulse): void;
  tap(x: number, y: number): void;
}

/** The canvas gestures of one layout; `detach` removes the listeners and releases the stick. */
export interface TouchZones {
  /** While false (editing), pointers are ignored and active gestures end. */
  setFeeding(on: boolean): void;
  detach(): void;
}

/** Starts reading touch pointers on `target` for the stick and zone controls of `controls`. */
export function attachTouchZones(
  input: InputRuntime,
  target: DeviceTargets["pointer"],
  controls: readonly ResolvedTouchControl[],
  options: {
    readonly deadzone: number;
    readonly tapSeconds: number;
    /** CSS px per rem (the root font size), which a stick's `sizeRem` resolves against. */
    readonly remPx: number;
  },
  hooks: TouchZoneHooks,
): TouchZones {
  const zones: ZoneState[] = [];
  controls.forEach((control, index) => {
    const canvasStick = control.kind === "stick" && control.stick?.mode === "floating";
    if (!canvasStick && control.kind !== "lookZone" && control.kind !== "swipeZone") return;
    zones.push({
      control,
      index,
      pointer: NONE,
      originX: 0,
      originY: 0,
      lastX: 0,
      lastY: 0,
      startMs: 0,
      travel: 0,
      swiped: false,
      pinch: NONE,
      pinchX: 0,
      pinchY: 0,
      pinchDistance: 0,
    });
  });
  const stickValue = { x: 0, y: 0 };
  let rectLeft = 0;
  let rectTop = 0;
  let rectWidth = 1;
  let rectHeight = 1;
  let feeding = true;

  const endStick = (zone: ZoneState): void => {
    zone.pointer = NONE;
    input.setVector("Touch.Stick", 0, 0);
    hooks.stick(zone.index, false, 0, 0, 0, 0);
  };
  const endAll = (): void => {
    for (const zone of zones) {
      if (zone.control.kind === "stick" && zone.pointer !== NONE) endStick(zone);
      zone.pointer = NONE;
      zone.pinch = NONE;
    }
  };

  const onPointerDown = (event: Event): void => {
    const touch = event as unknown as ZonePointerEvent;
    if (!feeding || touch.pointerType !== "touch") return;
    touch.preventDefault();
    input.noteDevice("touch");
    const rect = target.getBoundingClientRect();
    rectLeft = rect.left;
    rectTop = rect.top;
    rectWidth = rect.width > 0 ? rect.width : 1;
    rectHeight = rect.height > 0 ? rect.height : 1;
    const x = touch.clientX - rectLeft;
    const y = touch.clientY - rectTop;
    const zone = zoneAt(zones, x / rectWidth, y / rectHeight);
    if (zone === null) return;
    const kind = zone.control.kind;
    if (zone.pointer === NONE) {
      zone.pointer = touch.pointerId;
      zone.originX = zone.lastX = x;
      zone.originY = zone.lastY = y;
      zone.startMs = touch.timeStamp ?? 0;
      zone.travel = 0;
      zone.swiped = false;
      if (kind === "stick") {
        input.setVector("Touch.Stick", 0, 0);
        hooks.stick(zone.index, true, x, y, 0, 0);
      }
      return;
    }
    if (kind !== "lookZone" || zone.pinch !== NONE || !zone.control.look!.pinch) return;
    zone.pinch = touch.pointerId;
    zone.pinchX = x;
    zone.pinchY = y;
    zone.pinchDistance = Math.hypot(x - zone.lastX, y - zone.lastY);
    zone.travel = Infinity; // a pinch is never a tap
  };

  const onPointerMove = (event: Event): void => {
    const touch = event as unknown as ZonePointerEvent;
    if (!feeding || touch.pointerType !== "touch") return;
    const id = touch.pointerId;
    const x = touch.clientX - rectLeft;
    const y = touch.clientY - rectTop;
    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i];
      if (zone.pointer === id) moveMain(zone, x, y, touch.timeStamp ?? 0);
      else if (zone.pinch === id) {
        zone.pinchX = x;
        zone.pinchY = y;
        pinchStep(zone);
      }
    }
  };

  const moveMain = (zone: ZoneState, x: number, y: number, timeMs: number): void => {
    const control = zone.control;
    const dx = x - zone.lastX;
    const dy = y - zone.lastY;
    zone.lastX = x;
    zone.lastY = y;
    zone.travel += Math.abs(dx) + Math.abs(dy);
    if (control.kind === "stick") {
      const radius = control.sizeRem * options.remPx / 2;
      const sx = (x - zone.originX) / radius;
      const sy = control.stick!.axes === "horizontal" ? 0 : -(y - zone.originY) / radius;
      applyRadialDeadzone(sx, sy, options.deadzone, stickValue);
      input.setVector("Touch.Stick", stickValue.x, stickValue.y);
      hooks.stick(zone.index, true, zone.originX, zone.originY, stickValue.x, stickValue.y);
    } else if (control.kind === "lookZone") {
      if (zone.pinch !== NONE) pinchStep(zone);
      else if (control.look!.drag) input.addDelta2d("Touch.Drag", dx, -dy);
    } else if (!zone.swiped) {
      const totalX = x - zone.originX;
      const totalY = y - zone.originY;
      const seconds = (timeMs - zone.startMs) / 1000;
      if (seconds <= SWIPE_MAX_SECONDS && Math.hypot(totalX, totalY) >= SWIPE_MIN_PX) {
        zone.swiped = true;
        hooks.pulse(swipeOf(totalX, totalY));
      }
    }
  };

  const pinchStep = (zone: ZoneState): void => {
    const distance = Math.hypot(zone.pinchX - zone.lastX, zone.pinchY - zone.lastY);
    input.addDelta1d("Touch.Pinch", (distance - zone.pinchDistance) / TOUCH_PINCH_STEP);
    zone.pinchDistance = distance;
  };

  const onPointerEnd = (event: Event): void => {
    const touch = event as unknown as ZonePointerEvent;
    if (touch.pointerType !== "touch") return;
    const id = touch.pointerId;
    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i];
      if (zone.pinch === id) {
        zone.pinch = NONE; // the first finger keeps dragging
      } else if (zone.pointer === id) {
        if (zone.control.kind === "stick") {
          endStick(zone);
          continue;
        }
        if (zone.pinch !== NONE) {
          // The remaining finger keeps dragging from where it is.
          zone.pointer = zone.pinch;
          zone.lastX = zone.pinchX;
          zone.lastY = zone.pinchY;
          zone.pinch = NONE;
          continue;
        }
        zone.pointer = NONE;
        const look = zone.control.look;
        const seconds = ((touch.timeStamp ?? 0) - zone.startMs) / 1000;
        if (
          look !== null && look.tap && event.type === "pointerup" &&
          zone.travel <= TAP_MAX_TRAVEL_PX && seconds <= options.tapSeconds
        ) {
          hooks.pulse("Touch.Tap");
          hooks.tap(zone.lastX, zone.lastY);
        }
      }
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
  return {
    setFeeding(on) {
      if (!on) endAll();
      feeding = on;
    },
    detach() {
      target.removeEventListener("pointerdown", onPointerDown);
      target.removeEventListener("pointermove", onPointerMove);
      target.removeEventListener("pointerup", onPointerEnd);
      target.removeEventListener("pointercancel", onPointerEnd);
      if (style !== undefined) style.touchAction = previousTouchAction ?? "";
      endAll();
    },
  };
}

/** The first free-or-matching zone whose area contains the fraction point (sticks first). */
function zoneAt(zones: readonly ZoneState[], fx: number, fy: number): ZoneState | null {
  for (const pass of PASSES) {
    for (const zone of zones) {
      if (zone.control.kind !== pass) continue;
      const area = pass === "stick" ? zone.control.stick!.region : zone.control;
      const inside = fx >= area.x && fx < area.x + area.width && fy >= area.y &&
        fy < area.y + area.height;
      if (!inside) continue;
      // A stick or swipe zone takes one finger; a Look Zone a second one for the pinch.
      if (zone.pointer === NONE || (pass === "lookZone" && zone.pinch === NONE)) return zone;
    }
  }
  return null;
}

const PASSES = ["stick", "lookZone", "swipeZone"] as const;

function swipeOf(dx: number, dy: number): TouchPulse {
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? "Touch.SwipeRight" : "Touch.SwipeLeft";
  return dy > 0 ? "Touch.SwipeDown" : "Touch.SwipeUp";
}
