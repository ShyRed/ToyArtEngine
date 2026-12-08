/**
 * The Touch Layout check (INP-10; M18 contract §12.2, TAE3021): {@link validateTouchLayout} lists
 * every problem of a Project Definition's `input.touchLayouts` entry at once. A module of its own,
 * so the check and its error text load with the lazy touch runtime, not with the eager layout
 * types and constants of `touch_layout.ts`.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { touchErrors } from "./touch_errors.ts";
import {
  TOUCH_BUTTON_BINDINGS,
  TOUCH_CONTROL_KINDS,
  TOUCH_SIZE_REM_MAX,
  TOUCH_SIZE_REM_MIN,
  type TouchButtonBinding,
  type TouchControlKind,
  type TouchLayoutDefinition,
  type TouchRegion,
} from "./touch_layout.ts";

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
