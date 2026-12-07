/**
 * Touch Layouts (INP-10, INP-15; M18 contract §12.2, §12.4, ADR 0120): the Touch Controls of one
 * Perspective as plain data, the Player's customisation of them (stored in Local Settings as
 * `input.touchLayout`), and {@link validateTouchLayout} (TAE3021, every problem at once).
 *
 * Pure and DOM-free; the touch runtime that draws and feeds the controls is the lazy
 * `@toyart/input/touch` entry.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { touchErrors } from "./touch_errors.ts";

/** What a Touch Control is: a stick, a button, a Look Zone or a swipe zone. */
export type TouchControlKind = "stick" | "button" | "lookZone" | "swipeZone";

/** Every {@link TouchControlKind}. */
export const TOUCH_CONTROL_KINDS: readonly TouchControlKind[] = /* @__PURE__ */ Object.freeze([
  "stick",
  "button",
  "lookZone",
  "swipeZone",
]);

/** The Bindings a touch `button` control can press. */
export type TouchButtonBinding =
  | "Touch.ButtonA"
  | "Touch.ButtonB"
  | "Touch.ButtonC"
  | "Touch.ButtonD"
  | "Touch.ButtonE"
  | "Touch.ButtonF"
  | "Touch.Menu";

/** Every {@link TouchButtonBinding}. */
export const TOUCH_BUTTON_BINDINGS: readonly TouchButtonBinding[] = /* @__PURE__ */ Object.freeze([
  "Touch.ButtonA",
  "Touch.ButtonB",
  "Touch.ButtonC",
  "Touch.ButtonD",
  "Touch.ButtonE",
  "Touch.ButtonF",
  "Touch.Menu",
]);

/** A rectangle in fractions of the safe viewport (0..1 from left/top). */
export interface TouchRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** One Touch Control of a Touch Layout. */
export interface TouchControlDefinition {
  /** Unique in the layout, camelCase. */
  readonly id: string;
  readonly kind: TouchControlKind;
  /** Centre (stick, button) or top-left (zones) in the safe viewport, 0..1 from left/top. */
  readonly x: number;
  readonly y: number;
  /** Zones: size as a fraction of the safe viewport. */
  readonly width?: number;
  readonly height?: number;
  /** Stick and button diameter in rem at scale 1 (stick 7.5, button 4.5, menu 3). */
  readonly sizeRem?: number;
  /** Buttons: the binding they press. */
  readonly binding?: TouchButtonBinding;
  /** Sticks: "floating" centres where the finger lands inside `region`; "fixed" stays. */
  readonly stick?: {
    readonly mode: "fixed" | "floating";
    readonly axes?: "both" | "horizontal";
    /** Floating region (fractions of the safe viewport); default the left half. */
    readonly region?: TouchRegion;
  };
  /** Look Zones: which gestures they feed. Default all three. */
  readonly look?: { readonly drag?: boolean; readonly pinch?: boolean; readonly tap?: boolean };
  /** Label key; default the label of the first Action bound to `binding`. */
  readonly labelKey?: string;
}

/** The Touch Controls of one Perspective. */
export interface TouchLayoutDefinition {
  readonly controls: readonly TouchControlDefinition[];
}

/** The Player's change to one Touch Control (INP-15). */
export interface TouchControlOverride {
  /** 0..1, centre. */
  readonly x: number;
  readonly y: number;
  /** 0.75..1.5, step 0.05. */
  readonly scale: number;
  /** 0.2..1, step 0.05. */
  readonly opacity: number;
}

/** The Player's Touch Layout customisation (Local Settings `input.touchLayout`, §12.4). */
export interface TouchLayoutSettings {
  /** Mirror for left-handed use (x -> 1 - x, regions mirrored). Default false. */
  readonly mirrored: boolean;
  /** Overall scale 0.75..1.5, step 0.05. Default 1. */
  readonly scale: number;
  /** Overall opacity 0.2..1, step 0.05. Default 0.7. */
  readonly opacity: number;
  /** Per control, keyed "<perspective>/<controlId>". Default {}. */
  readonly controls: Readonly<Record<string, TouchControlOverride>>;
}

/** Smallest Touch Control scale (overall and per control). */
export const TOUCH_SCALE_MIN = 0.75;
/** Largest Touch Control scale (overall and per control). */
export const TOUCH_SCALE_MAX = 1.5;
/** Smallest Touch Control opacity (overall and per control). */
export const TOUCH_OPACITY_MIN = 0.2;
/** Largest Touch Control opacity (overall and per control). */
export const TOUCH_OPACITY_MAX = 1;
/** Scale and opacity values are multiples of this step. */
export const TOUCH_SETTING_STEP = 0.05;
/** Smallest `sizeRem` of a stick or button. */
export const TOUCH_SIZE_REM_MIN = 2;
/** Largest `sizeRem` of a stick or button. */
export const TOUCH_SIZE_REM_MAX = 12;

/** The default customisation: not mirrored, scale 1, opacity 0.7, no per-control overrides. */
export const DEFAULT_TOUCH_LAYOUT_SETTINGS: TouchLayoutSettings = /* @__PURE__ */ Object.freeze({
  mirrored: false,
  scale: 1,
  opacity: 0.7,
  controls: /* @__PURE__ */ Object.freeze({}),
});

const CONTROL_ID = /^[a-z][A-Za-z0-9]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFraction(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}

/**
 * Checks an untyped Touch Layout (a Project Definition's `input.touchLayouts` entry) and returns it
 * typed. Every problem is listed at once in one TAE3021: an unknown kind, a duplicate or
 * non-camelCase id, coordinates outside 0..1, a `sizeRem` outside 2..12, a button without a
 * binding, two buttons with one binding, and overlapping zones of the same kind. `path` prefixes
 * the problem paths ("input.touchLayouts.topDown").
 */
export function validateTouchLayout(layout: unknown, path: string): TouchLayoutDefinition {
  const problems: ValidationProblem[] = [];
  const problem = (at: string, message: string): void => {
    problems.push({ path: at, message });
  };
  const controls = isRecord(layout) ? layout.controls : undefined;
  if (!Array.isArray(controls)) {
    problem(`${path}.controls`, "expected a list of Touch Controls");
    throw touchErrors.invalidTouchLayout({ path }, problems);
  }
  const ids = new Set<string>();
  const bindings = new Set<string>();
  const zones: { readonly at: string; readonly kind: string; readonly rect: TouchRegion }[] = [];
  controls.forEach((control: unknown, index) => {
    const at = `${path}.controls[${index}]`;
    if (!isRecord(control)) return problem(at, "expected a Touch Control object");
    const { id, kind } = control;
    if (typeof id !== "string" || !CONTROL_ID.test(id)) {
      problem(`${at}.id`, "expected a camelCase id");
    } else if (ids.has(id)) problem(`${at}.id`, `duplicate id "${id}"`);
    else ids.add(id);
    if (!TOUCH_CONTROL_KINDS.includes(kind as TouchControlKind)) {
      problem(
        `${at}.kind`,
        `unknown kind ${String(kind)}; one of ${TOUCH_CONTROL_KINDS.join(", ")}`,
      );
    }
    for (const key of ["x", "y"] as const) {
      if (!isFraction(control[key])) problem(`${at}.${key}`, "expected a number in 0..1");
    }
    if (
      control.sizeRem !== undefined &&
      !(typeof control.sizeRem === "number" && control.sizeRem >= TOUCH_SIZE_REM_MIN &&
        control.sizeRem <= TOUCH_SIZE_REM_MAX)
    ) {
      problem(`${at}.sizeRem`, `expected a number in ${TOUCH_SIZE_REM_MIN}..${TOUCH_SIZE_REM_MAX}`);
    }
    if (kind === "button") {
      const binding = control.binding;
      if (!TOUCH_BUTTON_BINDINGS.includes(binding as TouchButtonBinding)) {
        problem(`${at}.binding`, `a button needs one of ${TOUCH_BUTTON_BINDINGS.join(", ")}`);
      } else if (bindings.has(binding as string)) {
        problem(`${at}.binding`, `another button already presses ${String(binding)}`);
      } else bindings.add(binding as string);
    }
    if (kind === "lookZone" || kind === "swipeZone") {
      const { x, y, width, height } = control;
      if (!isFraction(width) || width === 0) problem(`${at}.width`, "expected a number in 0..1");
      if (!isFraction(height) || height === 0) problem(`${at}.height`, "expected a number in 0..1");
      if (isFraction(x) && isFraction(width) && x + width > 1 + 1e-9) {
        problem(`${at}.width`, "the zone reaches past the right edge (x + width > 1)");
      }
      if (isFraction(y) && isFraction(height) && y + height > 1 + 1e-9) {
        problem(`${at}.height`, "the zone reaches past the bottom edge (y + height > 1)");
      }
      if ([x, y, width, height].every(isFraction)) {
        const rect = { x, y, width, height } as TouchRegion;
        for (const other of zones) {
          if (other.kind === kind && overlaps(other.rect, rect)) {
            problem(at, `overlaps ${other.at}, another ${kind}`);
          }
        }
        zones.push({ at, kind, rect });
      }
    }
  });
  if (problems.length > 0) throw touchErrors.invalidTouchLayout({ path }, problems);
  return layout as unknown as TouchLayoutDefinition;
}

/** True when two rectangles share an area (touching edges do not overlap). */
function overlaps(a: TouchRegion, b: TouchRegion): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height &&
    b.y < a.y + a.height;
}
