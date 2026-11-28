/**
 * The built-in "reduceMotion" Style Layer (M03 contract §11.7): browser Games push it when they are
 * created on a page whose `prefers-reduced-motion: reduce` media query matches. The layer is
 * registered in every style registry (`{ animation: { motionScale: 0.5 }, camera: { shakeScale: 0,
 * rollDeg: 0 } }`, priority 1000); Games toggle it with `game.style.push("reduceMotion")` and the
 * returned layer's `release()`.
 *
 * Internal module.
 *
 * @module
 */

import type { StyleLayer, StyleState } from "@toyart/style";

/** Id of the built-in accessibility layer. */
export const REDUCE_MOTION_LAYER = "reduceMotion";

/** True when the page asks for reduced motion (false outside browsers). */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Push "reduceMotion" when `prefersReduced` (default: the page's media query) is true; returns the
 * layer, or null when nothing was pushed.
 */
export function applyReducedMotion(
  style: StyleState,
  prefersReduced: boolean = prefersReducedMotion(),
): StyleLayer | null {
  return prefersReduced ? style.push(REDUCE_MOTION_LAYER) : null;
}
