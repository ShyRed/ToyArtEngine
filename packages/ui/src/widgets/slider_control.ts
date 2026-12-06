/**
 * The slider control (M16 contract §17.2, UI-15): a labelled `role="slider"` with `aria-valuetext`,
 * focusable in Screen focus groups; left/right adjust it by `step`. Styled by the UI Theme
 * (`.toy-slider`).
 *
 * @module
 */

import type { Selector } from "../bindings/bound.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import type { HudWidget } from "./hud/hud_widget.ts";

/** Options of {@link sliderControl}. */
export interface SliderControlOptions {
  /** String Table key of the label. */
  readonly labelKey: string;
  readonly min: number;
  readonly max: number;
  /** Step of left/right and of pointer drags; > 0. */
  readonly step: number;
  /** The current value (a Bound Value selector). */
  readonly value: Selector<number>;
  /** Text of the value (aria-valuetext and the visible readout); default the number. */
  readonly format?: (value: number) => string;
  /** Called with the new value on every change (keyboard, pointer, gamepad). */
  onChange(value: number): void;
}

/** A slider control; TAE9410 when min ≥ max or step ≤ 0, TAE9403 without a document. */
export function sliderControl(_ui: UiRuntime, _options: SliderControlOptions): HudWidget {
  throw new Error("not implemented: sliderControl");
}
