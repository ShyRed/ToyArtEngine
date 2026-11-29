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
  /** Since M05: opens the Game's pause Screen (gameplay context; Escape, Gamepad.Start). */
  pause: true;
  /** Since M05: menu navigation (context "menu"). Moves focus up. */
  menuUp: true;
  /** Since M05: moves focus down (context "menu"). */
  menuDown: true;
  /** Since M05: moves focus left or steps a value control back (context "menu"). */
  menuLeft: true;
  /** Since M05: moves focus right or steps a value control forward (context "menu"). */
  menuRight: true;
  /** Since M05: activates the focused item (context "menu"). */
  menuConfirm: true;
  /** Since M05: back / close the Screen (context "menu"). */
  menuBack: true;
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
