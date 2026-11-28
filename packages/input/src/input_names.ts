/**
 * Action and Axis names (INP-04): type maps Games extend by augmenting `@toyart/engine`.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";

/** Action names (pressed/released intents). Games add names by augmenting `@toyart/engine`. */
export interface InputActions {
  jump: true;
  interact: true;
  /** Since M02 (Bindings ShiftLeft, ShiftRight, Gamepad.R1; contract §9.1). */
  dash: true;
}
/** Axis names with their dimension. */
export interface InputAxes {
  move: "2d";
  look: "2d";
  zoom: "1d";
}
/** Every Action name. */
export type ActionName = keyof InputActions & string;
/** Every Axis name. */
export type AxisName = keyof InputAxes & string;
/** Value of an Axis: Vec2 (each component -1..1, y+ = up/forward) for 2D, number for 1D. */
export type AxisValue<K extends AxisName> = InputAxes[K] extends "2d" ? Vec2 : number;
