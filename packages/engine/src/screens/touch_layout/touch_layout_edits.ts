/**
 * The settings edits of the touch layout Screen (INP-15; M18 contract §12.4), as pure functions
 * over the Player's `input.touchLayout` value: move, resize and fade one control (its override is
 * created from where it is now), mirror, and Reset for one Perspective. Scale and opacity are
 * snapped to the 0.05 grid and clamped; positions are clamped to 0..1 and rounded to 0.001.
 *
 * Internal module of the lazy touch layout Screen.
 *
 * @module
 */

import type { Perspective } from "@toyart/core";
import {
  DEFAULT_TOUCH_LAYOUT_SETTINGS,
  TOUCH_OPACITY_MAX,
  TOUCH_OPACITY_MIN,
  TOUCH_SCALE_MAX,
  TOUCH_SCALE_MIN,
  TOUCH_SETTING_STEP,
  type TouchControlOverride,
  type TouchLayoutSettings,
} from "@toyart/input";
import type { ResolvedTouchControl } from "@toyart/input/touch";

/** The centre of `control` in override space (before mirroring). */
export function overrideCentre(
  control: ResolvedTouchControl,
  mirrored: boolean,
): { readonly x: number; readonly y: number } {
  const zone = control.kind === "lookZone" || control.kind === "swipeZone";
  const x = zone ? control.x + control.width / 2 : control.x;
  const y = zone ? control.y + control.height / 2 : control.y;
  return { x: mirrored ? 1 - x : x, y };
}

/** The current override of `control` (the layout position at scale and opacity 1 when none). */
export function overrideOf(
  settings: TouchLayoutSettings,
  control: ResolvedTouchControl,
): TouchControlOverride {
  const stored = settings.controls[control.key];
  if (stored !== undefined) return stored;
  const centre = overrideCentre(control, settings.mirrored);
  return { x: centre.x, y: centre.y, scale: 1, opacity: 1 };
}

/** `settings` with `change` applied to `control`'s override. */
export function withControlChange(
  settings: TouchLayoutSettings,
  control: ResolvedTouchControl,
  change: Partial<TouchControlOverride>,
): TouchLayoutSettings {
  const current = overrideOf(settings, control);
  const next: TouchControlOverride = {
    x: position(change.x ?? current.x),
    y: position(change.y ?? current.y),
    scale: onGrid(change.scale ?? current.scale, TOUCH_SCALE_MIN, TOUCH_SCALE_MAX),
    opacity: onGrid(change.opacity ?? current.opacity, TOUCH_OPACITY_MIN, TOUCH_OPACITY_MAX),
  };
  return { ...settings, controls: { ...settings.controls, [control.key]: next } };
}

/** `settings` mirrored or not. */
export function withMirrored(
  settings: TouchLayoutSettings,
  mirrored: boolean,
): TouchLayoutSettings {
  return { ...settings, mirrored };
}

/**
 * Reset (§12.4): clears the overrides of `perspective` and resets mirror, scale and opacity; the
 * other Perspectives' overrides stay.
 */
export function resetPerspective(
  settings: TouchLayoutSettings,
  perspective: Perspective,
): TouchLayoutSettings {
  const prefix = `${perspective}/`;
  const controls = Object.fromEntries(
    Object.entries(settings.controls).filter(([key]) => !key.startsWith(prefix)),
  );
  return {
    mirrored: DEFAULT_TOUCH_LAYOUT_SETTINGS.mirrored,
    scale: DEFAULT_TOUCH_LAYOUT_SETTINGS.scale,
    opacity: DEFAULT_TOUCH_LAYOUT_SETTINGS.opacity,
    controls,
  };
}

function position(value: number): number {
  const clamped = value < 0 ? 0 : value > 1 ? 1 : value;
  return Math.round(clamped * 1000) / 1000;
}

/** Snapped to the 0.05 grid inside `min..max`. */
function onGrid(value: number, min: number, max: number): number {
  const snapped = Math.round(Math.round(value / TOUCH_SETTING_STEP) * TOUCH_SETTING_STEP * 100) /
    100;
  return snapped < min ? min : snapped > max ? max : snapped;
}
