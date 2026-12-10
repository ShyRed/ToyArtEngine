/**
 * The slider control (M16 contract §17.2, UI-15): a labelled `role="slider"` with `aria-valuetext`,
 * focusable in Screen focus groups; left/right adjust it by `step`. Styled by the UI Theme
 * (`.toy-slider`).
 *
 * Structure: `<div class="toy-slider">` holds the label (`.toy-text`, the slider's accessible name),
 * the slider (`.toy-slider__control`, a `[data-toy-focusable]` item with a track and fill, no
 * interactive children) and an `aria-hidden` readout (`.toy-slider__value`). Input:
 *
 * - menuLeft/menuRight (keyboard arrows, D-pad, left stick) step by `step` through Screen
 *   navigation (the slider registers itself as a value control, `value_controls.ts`);
 * - Home/End jump to `min`/`max`, PageDown/PageUp step by ten steps;
 * - a pointer press on the slider jumps to that position and dragging follows it.
 *
 * Every change calls `onChange` with the value snapped to `min + k × step` and clamped; nothing is
 * called when the snapped value equals the shown one. One Bound over the value (re-rendered after a
 * locale switch too, so a localized `format` follows it) writes the readout, `aria-valuenow`,
 * `aria-valuetext` and the fill width (`--toy-slider-fill`).
 *
 * @module
 */

import type { Selector } from "../bindings/bound.ts";
import { screensInternal } from "../screens/screens_internal.ts";
import { registerValueControl } from "../screens/value_controls.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import { controlErrors } from "./control_errors.ts";
import { ensureControlCss } from "./controls_css.ts";
import { type HudWidget, widgetElement } from "./hud/hud_widget.ts";

/** Options of {@link sliderControl}. */
export interface SliderControlOptions {
  /** String Table key of the label. */
  readonly labelKey: string;
  /** Lowest value; below `max`. */
  readonly min: number;
  /** Highest value; above `min`. */
  readonly max: number;
  /** Step of left/right and of pointer drags; > 0. */
  readonly step: number;
  /** The current value (a Bound Value selector). */
  readonly value: Selector<number>;
  /** Text of the value (aria-valuetext and the visible readout); default the number. */
  readonly format?: (value: number) => string;
  /** Called with the new value on every change (keyboard, pointer, gamepad). */
  onChange(value: number): void;
  /**
   * Since M18 (§14): while true the slider ignores input and is `aria-disabled` (Game Speed in a
   * Room). Default never.
   */
  readonly disabled?: Selector<boolean>;
  /**
   * Since M18 (§14): String Table key of a hint shown under the slider while it is disabled
   * (`.toy-slider__hint`, the slider's `aria-describedby`).
   */
  readonly disabledHintKey?: string;
}

/** PageUp/PageDown move this many steps (TUNED). */
const PAGE_STEPS = 10;

/** `value` snapped to `min + k × step`, clamped to [min, max] and rounded to 6 decimals. */
export function snapSliderValue(
  value: number,
  options: Pick<SliderControlOptions, "min" | "max" | "step">,
): number {
  const { min, max, step } = options;
  if (!Number.isFinite(value)) return min;
  const steps = Math.round((value - min) / step);
  const snapped = Math.round((min + steps * step) * 1e6) / 1e6;
  return Math.min(max, Math.max(min, snapped));
}

/** Throws TAE9410 for options a slider cannot use. */
function checkOptions(options: SliderControlOptions): void {
  const { min, max, step } = options;
  let problem: string | null = null;
  if (!Number.isFinite(min) || !Number.isFinite(max)) problem = "min and max must be finite";
  else if (min >= max) problem = `min (${min}) must be below max (${max})`;
  else if (!Number.isFinite(step) || step <= 0) problem = `step must be above 0 (got ${step})`;
  if (problem !== null) {
    throw controlErrors.invalidControlOptions({ control: "sliderControl", problem });
  }
}

/** A slider control; TAE9410 when min ≥ max or step ≤ 0, TAE9403 without a document. */
export function sliderControl(ui: UiRuntime, options: SliderControlOptions): HudWidget {
  checkOptions(options);
  const { min, max, step } = options;
  const format = options.format ?? ((value: number) => String(value));
  const element = widgetElement(ui, "sliderControl", "div", "toy-slider");
  const label = widgetElement(ui, "sliderControl", "span", "toy-text");
  label.id = `${screensInternal(ui.screens).nextId("toy-slider")}-label`;
  label.setAttribute("data-toy-text", options.labelKey);
  const control = widgetElement(ui, "sliderControl", "div", "toy-slider__control");
  control.setAttribute("role", "slider");
  control.setAttribute("tabindex", "-1");
  control.setAttribute("data-toy-focusable", "");
  control.setAttribute("aria-labelledby", label.id);
  control.setAttribute("aria-orientation", "horizontal");
  control.setAttribute("aria-valuemin", String(min));
  control.setAttribute("aria-valuemax", String(max));
  const track = widgetElement(ui, "sliderControl", "span", "toy-slider__track");
  track.setAttribute("aria-hidden", "true");
  track.append(widgetElement(ui, "sliderControl", "span", "toy-slider__fill"));
  control.append(track);
  const output = widgetElement(ui, "sliderControl", "output", "toy-slider__value");
  output.setAttribute("aria-hidden", "true");
  element.append(label, control, output);
  ensureControlCss(ui);
  let disabled = false;
  const disabledBound = options.disabled === undefined ? null : ui.bind(options.disabled);
  if (disabledBound !== null) {
    const hintKey = options.disabledHintKey;
    const hint = hintKey === undefined
      ? null
      : widgetElement(ui, "sliderControl", "span", "toy-text toy-slider__hint");
    if (hint !== null && hintKey !== undefined) {
      hint.id = `${label.id}-hint`;
      hint.setAttribute("data-toy-text", hintKey);
      element.append(hint);
    }
    disabledBound.watch((value) => {
      disabled = value;
      control.setAttribute("aria-disabled", String(value));
      if (hint === null) return;
      hint.toggleAttribute("hidden", !value);
      if (value) control.setAttribute("aria-describedby", hint.id);
      else control.removeAttribute("aria-describedby");
    }, { immediate: true });
  }

  // The shown value, moved at once by a change (two steps within one Frame step twice) and re-read
  // from the value selector by every render.
  let shown = min;
  const change = (value: number) => {
    if (disabled) return;
    const next = snapSliderValue(value, options);
    if (next === shown) return;
    shown = next;
    options.onChange(next);
  };
  registerValueControl(control, (delta) => change(shown + delta * step));

  control.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    let target: number | null = null;
    if (key === "Home") target = min;
    else if (key === "End") target = max;
    else if (key === "PageUp") target = shown + PAGE_STEPS * step;
    else if (key === "PageDown") target = shown - PAGE_STEPS * step;
    if (target === null) return;
    event.preventDefault();
    change(target);
  });

  let dragging = false;
  const fromPointer = (event: Event) => {
    const rect = control.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = (event as PointerEvent).clientX;
    const fraction = Math.min(1, Math.max(0, (x - rect.left) / rect.width));
    change(min + fraction * (max - min));
  };
  control.addEventListener("pointerdown", (event) => {
    dragging = true;
    const pointer = event as PointerEvent;
    (control as { setPointerCapture?: (id: number) => void }).setPointerCapture?.(
      pointer.pointerId,
    );
    if (ui.document?.activeElement !== control) control.focus();
    fromPointer(event);
  });
  control.addEventListener("pointermove", (event) => {
    if (dragging) fromPointer(event);
  });
  const stop = () => void (dragging = false);
  control.addEventListener("pointerup", stop);
  control.addEventListener("pointercancel", stop);

  let renderedVersion = -1;
  const render = (value: number) => {
    shown = value;
    renderedVersion = ui.localization.version;
    const text = format(value);
    output.textContent = text;
    control.setAttribute("aria-valuenow", String(value));
    control.setAttribute("aria-valuetext", text);
    const percent = Math.round(((value - min) / (max - min)) * 1000) / 10;
    control.style.setProperty("--toy-slider-fill", `${percent}%`);
  };
  // The same value counts as changed after a locale switch, so the formatted text follows it.
  const bound = ui.bind((world) => snapSliderValue(options.value(world), options), {
    equals: (previous, next) => previous === next && renderedVersion === ui.localization.version,
  });
  shown = bound.value;
  bound.watch(render, { immediate: true });
  return {
    element,
    dispose() {
      bound.dispose();
      disabledBound?.dispose();
    },
  };
}
