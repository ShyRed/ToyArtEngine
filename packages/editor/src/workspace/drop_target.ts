/**
 * Drop-target geometry of a tab drag (M22 §7.2), pure so it is tested without a DOM: the 4 px
 * drag threshold, the insert index in a tab strip, and the split zones (the outer 30 % of a group
 * along its dock's long axis).
 *
 * @module
 */

import type { DockSide } from "./workspace_layout.ts";

/** TUNED (M22 §7.2): pointer travel before a pressed tab starts dragging, in px. */
export const DRAG_THRESHOLD_PX = 4;
/** TUNED (M22 §7.2): the share of a group's long axis at each end that splits it. */
export const SPLIT_ZONE = 0.3;

/** A rectangle in CSS px (a `DOMRect` satisfies it). */
export interface RectLike {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** True once the pointer moved far enough from where the tab was pressed. */
export function passedDragThreshold(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX;
}

/** True when the dock's groups stack vertically (left and right docks). */
export function stacksVertically(side: DockSide): boolean {
  return side !== "bottom";
}

/** The tab index a drop at `x` inserts before (after the last tab: the tab count). */
export function tabInsertIndex(tabs: readonly RectLike[], x: number): number {
  const index = tabs.findIndex((tab) => x < tab.left + tab.width / 2);
  return index === -1 ? tabs.length : index;
}

/**
 * Whether a point over a group's body splits it: `before` or `after` in the outer
 * {@link SPLIT_ZONE} along the dock's long axis, else null (the drop joins the group's tabs).
 */
export function splitPosition(
  group: RectLike,
  x: number,
  y: number,
  side: DockSide,
): "before" | "after" | null {
  const vertical = stacksVertically(side);
  const length = vertical ? group.height : group.width;
  if (!(length > 0)) return null;
  const along = (vertical ? y - group.top : x - group.left) / length;
  if (along < SPLIT_ZONE) return "before";
  if (along > 1 - SPLIT_ZONE) return "after";
  return null;
}

/** TUNED (M22 §7.2): keyboard resize steps of dock edges and group splitters, in px. */
export const RESIZE_STEP_PX = 8;
export const RESIZE_STEP_SHIFT_PX = 32;

/**
 * The px change of an arrow key on a dock edge or splitter (0 for other keys): growing toward the
 * viewport for docks, toward the end of the long axis for splitters.
 */
export function arrowResizeDelta(
  key: string,
  shift: boolean,
  axis: "horizontal" | "vertical",
): number {
  const step = shift ? RESIZE_STEP_SHIFT_PX : RESIZE_STEP_PX;
  if (axis === "horizontal") return key === "ArrowRight" ? step : key === "ArrowLeft" ? -step : 0;
  return key === "ArrowDown" ? step : key === "ArrowUp" ? -step : 0;
}
