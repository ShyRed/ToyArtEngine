/**
 * Resolving a Touch Layout (INP-10, INP-15; M18 contract §12.2, §12.4): the Perspective's layout
 * (the Project's replacement or {@link DEFAULT_TOUCH_LAYOUTS}), then the Player's per-control
 * overrides, then mirroring, then the overall scale and opacity (multiplied with the per-control
 * values and clamped to 0.75..1.5 and 0.2..1).
 *
 * Pure and DOM-free; part of the lazy `@toyart/input/touch` entry.
 *
 * @module
 */

import type { Perspective } from "@toyart/core";
import { PERSPECTIVES } from "@toyart/core";
import { DEFAULT_TOUCH_LAYOUTS } from "./default_touch_layouts.ts";
import {
  TOUCH_OPACITY_MAX,
  TOUCH_OPACITY_MIN,
  TOUCH_SCALE_MAX,
  TOUCH_SCALE_MIN,
  type TouchButtonBinding,
  type TouchControlDefinition,
  type TouchControlKind,
  type TouchLayoutDefinition,
  type TouchLayoutSettings,
  type TouchRegion,
} from "./touch_layout.ts";
import { validateTouchLayout } from "./touch_layout_validate.ts";

/** Default stick diameter in rem at scale 1. */
export const STICK_SIZE_REM = 7.5;
/** Default button diameter in rem at scale 1. */
export const BUTTON_SIZE_REM = 4.5;
/** Default menu button diameter in rem at scale 1. */
export const MENU_SIZE_REM = 3;

/** One Touch Control after the Project layout, the Player's overrides and mirroring. */
export interface ResolvedTouchControl {
  readonly id: string;
  /** The Local Settings key of its override: "<perspective>/<id>". */
  readonly key: string;
  readonly kind: TouchControlKind;
  /** Centre (stick, button) or top-left (zones), fractions of the safe viewport. */
  readonly x: number;
  readonly y: number;
  /** Zones: size as a fraction of the safe viewport; 0 for sticks and buttons. */
  readonly width: number;
  readonly height: number;
  /** Sticks and buttons: diameter in rem with the scale applied; 0 for zones. */
  readonly sizeRem: number;
  /** The effective scale (0.75..1.5) and opacity (0.2..1). */
  readonly scale: number;
  readonly opacity: number;
  /** Buttons: the binding they press; null otherwise. */
  readonly binding: TouchButtonBinding | null;
  /** Sticks: mode, axes and the (mirrored) floating region; null otherwise. */
  readonly stick: {
    readonly mode: "fixed" | "floating";
    readonly axes: "both" | "horizontal";
    readonly region: TouchRegion;
  } | null;
  /** Look Zones: the gestures they feed; null otherwise. */
  readonly look: { readonly drag: boolean; readonly pinch: boolean; readonly tap: boolean } | null;
  /** The control's label key, when the layout names one. */
  readonly labelKey: string | null;
}

/** A Touch Layout ready for the touch runtime (`TouchRuntime.layout`). */
export interface ResolvedTouchLayout {
  readonly perspective: Perspective;
  readonly mirrored: boolean;
  readonly controls: readonly ResolvedTouchControl[];
}

/**
 * The layout of every Perspective: {@link DEFAULT_TOUCH_LAYOUTS} with the Project's replacements
 * (`input.touchLayouts`), each checked by `validateTouchLayout` (TAE3021).
 */
export function resolveTouchLayouts(
  project: Partial<Readonly<Record<Perspective, unknown>>> | undefined,
): Readonly<Record<Perspective, TouchLayoutDefinition>> {
  const layouts = { ...DEFAULT_TOUCH_LAYOUTS };
  if (project === undefined) return layouts;
  for (const perspective of PERSPECTIVES) {
    const layout = project[perspective];
    if (layout === undefined) continue;
    layouts[perspective] = validateTouchLayout(layout, `input.touchLayouts.${perspective}`);
  }
  return layouts;
}

/** Applies the Player's `settings` to `layouts[perspective]` (contract §12.4 order). */
export function resolveTouchLayout(
  perspective: Perspective,
  layouts: Readonly<Record<Perspective, TouchLayoutDefinition>>,
  settings: TouchLayoutSettings,
): ResolvedTouchLayout {
  const mirrored = settings.mirrored;
  const controls = layouts[perspective].controls.map((control) =>
    resolveControl(perspective, control, settings, mirrored)
  );
  return { perspective, mirrored, controls };
}

/** Clamps `value` into `min..max`. */
export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** x of a centre in override space (before mirroring) from a displayed centre. */
export function unmirrorX(x: number, mirrored: boolean): number {
  return mirrored ? 1 - x : x;
}

function resolveControl(
  perspective: Perspective,
  control: TouchControlDefinition,
  settings: TouchLayoutSettings,
  mirrored: boolean,
): ResolvedTouchControl {
  const key = `${perspective}/${control.id}`;
  const override = settings.controls[key];
  const zone = control.kind === "lookZone" || control.kind === "swipeZone";
  const width = zone ? control.width ?? 0 : 0;
  const height = zone ? control.height ?? 0 : 0;
  // Overrides store a centre; zones keep their top-left, inside the viewport.
  let x = control.x;
  let y = control.y;
  if (override !== undefined) {
    x = zone ? clamp(override.x - width / 2, 0, 1 - width) : clamp(override.x, 0, 1);
    y = zone ? clamp(override.y - height / 2, 0, 1 - height) : clamp(override.y, 0, 1);
  }
  if (mirrored) x = zone ? 1 - x - width : 1 - x;
  const scale = clamp((override?.scale ?? 1) * settings.scale, TOUCH_SCALE_MIN, TOUCH_SCALE_MAX);
  const opacity = clamp(
    (override?.opacity ?? 1) * settings.opacity,
    TOUCH_OPACITY_MIN,
    TOUCH_OPACITY_MAX,
  );
  const baseSize = control.sizeRem ?? defaultSizeRem(control);
  return {
    id: control.id,
    key,
    kind: control.kind,
    x,
    y,
    width,
    height,
    sizeRem: zone ? 0 : baseSize * scale,
    scale,
    opacity,
    binding: control.kind === "button" ? control.binding ?? null : null,
    stick: control.kind === "stick" ? resolveStick(control, mirrored) : null,
    look: control.kind === "lookZone"
      ? {
        drag: control.look?.drag ?? true,
        pinch: control.look?.pinch ?? true,
        tap: control.look?.tap ?? true,
      }
      : null,
    labelKey: control.labelKey ?? null,
  };
}

function defaultSizeRem(control: TouchControlDefinition): number {
  if (control.kind === "stick") return STICK_SIZE_REM;
  return control.binding === "Touch.Menu" ? MENU_SIZE_REM : BUTTON_SIZE_REM;
}

function resolveStick(
  control: TouchControlDefinition,
  mirrored: boolean,
): NonNullable<ResolvedTouchControl["stick"]> {
  const region = control.stick?.region ?? { x: 0, y: 0, width: 0.5, height: 1 };
  return {
    mode: control.stick?.mode ?? "floating",
    axes: control.stick?.axes ?? "both",
    region: mirrored ? { ...region, x: 1 - region.x - region.width } : region,
  };
}
