/**
 * The default Touch Layouts, one per Perspective (INP-10; M18 contract §12.2, TUNED). A Project
 * Definition's `input.touchLayouts` replaces a Perspective's layout; Players then move, resize,
 * fade and mirror the controls in Local Settings (§12.4).
 *
 * Shared by every Perspective: buttons A (0.88, 0.80), B (0.76, 0.86) and C (0.80, 0.64) at
 * 4.5 rem, and the menu button (0.95, 0.06) at 3 rem.
 *
 * @module
 */

import type { Perspective } from "@toyart/core";
import type { TouchControlDefinition, TouchLayoutDefinition } from "./touch_layout.ts";

const BUTTONS: readonly TouchControlDefinition[] = [
  { id: "buttonA", kind: "button", x: 0.88, y: 0.8, sizeRem: 4.5, binding: "Touch.ButtonA" },
  { id: "buttonB", kind: "button", x: 0.76, y: 0.86, sizeRem: 4.5, binding: "Touch.ButtonB" },
  { id: "buttonC", kind: "button", x: 0.8, y: 0.64, sizeRem: 4.5, binding: "Touch.ButtonC" },
  { id: "menu", kind: "button", x: 0.95, y: 0.06, sizeRem: 3, binding: "Touch.Menu" },
];

/** A floating move stick whose region is the left `width` of the safe viewport. */
function moveStick(width: number, axes: "both" | "horizontal"): TouchControlDefinition {
  return {
    id: "move",
    kind: "stick",
    x: width / 2,
    y: 0.75,
    sizeRem: 7.5,
    stick: { mode: "floating", axes, region: { x: 0, y: 0, width, height: 1 } },
  };
}

/** Builds the table (a function, so bundlers drop it when nothing reads the constant). */
function defaultTouchLayouts(): Readonly<Record<Perspective, TouchLayoutDefinition>> {
  return {
    sideScroller: {
      controls: [
        moveStick(0.45, "horizontal"),
        ...BUTTONS,
        { id: "swipe", kind: "swipeZone", x: 0.5, y: 0, width: 0.5, height: 1 },
      ],
    },
    topDown: {
      controls: [
        moveStick(0.5, "both"),
        ...BUTTONS,
        {
          id: "look",
          kind: "lookZone",
          x: 0.5,
          y: 0,
          width: 0.5,
          height: 1,
          look: { drag: false, pinch: true, tap: true },
        },
      ],
    },
    full3d: {
      controls: [
        moveStick(0.5, "both"),
        { id: "look", kind: "lookZone", x: 0.5, y: 0, width: 0.5, height: 1 },
        ...BUTTONS,
      ],
    },
  };
}

/** The default Touch Layout of each Perspective (§12.2 table). */
export const DEFAULT_TOUCH_LAYOUTS: Readonly<Record<Perspective, TouchLayoutDefinition>> =
  /* @__PURE__ */ defaultTouchLayouts();
