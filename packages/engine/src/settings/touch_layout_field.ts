/**
 * The `input.touchLayout` part of the settings document (INP-15; M18 contract §3, §12.4): its
 * field schema and the grid checks the field schema cannot express (scale and opacity in steps of
 * 0.05, control keys "<perspective>/<controlId>").
 *
 * @module
 */

import { field, PERSPECTIVES, type ValidationProblem } from "@toyart/core";
import {
  TOUCH_OPACITY_MAX,
  TOUCH_OPACITY_MIN,
  TOUCH_SCALE_MAX,
  TOUCH_SCALE_MIN,
  TOUCH_SETTING_STEP,
  type TouchLayoutSettings,
} from "@toyart/input";

/** Keys of `input.touchLayout.controls`: "<perspective>/<controlId>". */
const TOUCH_CONTROL_KEY = new RegExp(`^(${PERSPECTIVES.join("|")})/[a-z][A-Za-z0-9]*$`);

const scaleField = (fallback: number) =>
  field.number({ default: fallback, min: TOUCH_SCALE_MIN, max: TOUCH_SCALE_MAX });
const opacityField = (fallback: number) =>
  field.number({ default: fallback, min: TOUCH_OPACITY_MIN, max: TOUCH_OPACITY_MAX });

/** Field schema of `input.touchLayout`. */
export const touchLayoutSettingsField = field.object({
  mirrored: field.boolean({ doc: "Mirror the Touch Controls for left-handed use." }),
  scale: scaleField(1),
  opacity: opacityField(0.7),
  controls: field.record(
    field.object({
      x: field.number({ default: 0.5, min: 0, max: 1, doc: "Centre, 0..1 from the left." }),
      y: field.number({ default: 0.5, min: 0, max: 1, doc: "Centre, 0..1 from the top." }),
      scale: scaleField(1),
      opacity: opacityField(1),
    }),
    { doc: 'Per-control overrides keyed "<perspective>/<controlId>".' },
  ),
}, {
  doc:
    "The Player's Touch Layout customisation: mirroring, scale 0.75-1.5 and opacity 0.2-1 (steps of 0.05), per-control overrides.",
});

/** True when `value` is a multiple of `step` (within 1e-9 steps). */
export function isMultipleOf(value: number, step: number): boolean {
  const steps = value / step;
  return Math.abs(steps - Math.round(steps)) < 1e-9;
}

/** Adds a problem when `value` is off the `step` grid (ranges are checked by the field schema). */
export function checkStep(
  problems: ValidationProblem[],
  path: string,
  value: number,
  step: number,
): void {
  if (!isMultipleOf(value, step)) problems.push({ path, message: `a multiple of ${step}` });
}

/** The grid and key checks of `input.touchLayout`. */
export function checkTouchLayoutSettings(
  settings: TouchLayoutSettings,
  problems: ValidationProblem[],
): void {
  checkStep(problems, "input.touchLayout.scale", settings.scale, TOUCH_SETTING_STEP);
  checkStep(problems, "input.touchLayout.opacity", settings.opacity, TOUCH_SETTING_STEP);
  for (const [key, control] of Object.entries(settings.controls)) {
    const path = `input.touchLayout.controls.${key}`;
    if (!TOUCH_CONTROL_KEY.test(key)) {
      problems.push({ path, message: 'keys are "<perspective>/<controlId>"' });
    }
    checkStep(problems, `${path}.scale`, control.scale, TOUCH_SETTING_STEP);
    checkStep(problems, `${path}.opacity`, control.opacity, TOUCH_SETTING_STEP);
  }
}
