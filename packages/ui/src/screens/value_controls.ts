/**
 * Value controls of Screen navigation (M16 contract §17.2): a widget whose value menuLeft and
 * menuRight step (the slider control) registers its step function here, and `stepValueControl`
 * (`navigation.ts`) calls it instead of moving focus. Keyed by element in a WeakMap, so a removed
 * widget is forgotten with its element.
 *
 * @module
 */

import type { UiBaseElement } from "../dom/ui_dom.ts";

/** Steps a value control by one step down (-1) or up (+1). */
export type ValueControlStep = (delta: 1 | -1) => void;

const steps = new WeakMap<UiBaseElement, ValueControlStep>();

/** Makes `element` (a focus group item) a value control that menuLeft/menuRight step with `step`. */
export function registerValueControl(element: UiBaseElement, step: ValueControlStep): void {
  steps.set(element, step);
}

/** The step function of the value control `element`, or undefined when it is none. */
export function valueControlStep(element: UiBaseElement): ValueControlStep | undefined {
  return steps.get(element);
}
