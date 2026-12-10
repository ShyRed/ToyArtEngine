/**
 * The Choice Stepper (M05 contract §12.4): a menu-friendly replacement of a native select, a
 * `role="slider"` focus group item (`[data-toy-focusable]`, roving tabindex) whose value
 * menuLeft/menuRight and its two arrow buttons step; `menuConfirm` steps forward (navigation calls
 * the registered value control step, never the arrow buttons). The arrow buttons are siblings of the slider inside
 * `.toy-stepper`, never its children: a slider may not contain interactive content (axe
 * `nested-interactive`, §12.4 implementation note). One Bound over the choice index (which also
 * counts as changed after a locale switch) writes the `<output>` text, `aria-valuetext`,
 * `aria-valuenow`, `lang` and the arrow buttons' `disabled` state, so a step or a locale switch
 * re-renders at most once per flush (I1). The arrow buttons are named in context ("Next option
 * Language"). `lang` marks the visible text only (fonts, hyphenation): the spoken value is the
 * slider's `aria-valuetext`, read in the Overlay's language. Since M21 a choice may carry a hint
 * (`hintKey`), shown under the stepper and named by `aria-describedby` while it is selected (the
 * Quality stepper's "For strong graphics cards." under Ultra).
 *
 * @module
 */

import type { Selector } from "../bindings/bound.ts";
import type { UiElement } from "../dom/ui_dom.ts";
import { screensInternal } from "../screens/screens_internal.ts";
import { registerValueControl } from "../screens/value_controls.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import { type HudWidget, widgetElement } from "./hud/hud_widget.ts";

/** Options of choiceStepper. */
export interface ChoiceStepperOptions<T extends string> {
  /** String key of the visible label; it is also the slider's accessible name. */
  readonly labelKey: string;
  /**
   * At least 2 choices (TAE9405 otherwise); `key` is the String Table key of the shown text;
   * `lang` (optional) marks the visible text's language (endonyms in a Language stepper, §10.1).
   */
  readonly choices: readonly {
    readonly value: T;
    readonly key: string;
    readonly lang?: string;
    /** Since M21: String Table key of a hint shown while this choice is selected. */
    readonly hintKey?: string;
  }[];
  /** The current value, re-read every flush (a value outside `choices` shows the first choice). */
  readonly value: Selector<T>;
  /** Called with the new value on every step (the selector shows it from the next flush on). */
  readonly onChange: (value: T) => void;
  /** Wrap from the last choice to the first and back. Default true. */
  readonly wrap?: boolean;
}

/**
 * An arrow button (mouse and touch target only: never a focus group item). Its accessible name is
 * its own label followed by the stepper's (`aria-labelledby` naming itself first).
 */
function arrowButton(
  ui: UiRuntime,
  className: string,
  labelKey: string,
  glyph: string,
  ids: { readonly own: string; readonly stepperLabel: string },
) {
  const button = widgetElement(ui, "choiceStepper", "button", `toy-icon-button ${className}`);
  button.id = ids.own;
  button.setAttribute("type", "button");
  button.setAttribute("tabindex", "-1");
  button.setAttribute("data-toy-label", labelKey);
  button.setAttribute("aria-labelledby", `${ids.own} ${ids.stepperLabel}`);
  const icon = widgetElement(ui, "choiceStepper", "span", "toy-stepper__arrow");
  icon.setAttribute("aria-hidden", "true");
  icon.append(glyph);
  button.append(icon);
  // A click keeps focus on the slider: the button itself never takes focus.
  const keepFocus = (event: Event) => event.preventDefault();
  button.addEventListener("pointerdown", keepFocus);
  button.addEventListener("mousedown", keepFocus);
  return button;
}

/** Builds a Choice Stepper; mount `widget.element` inside a Screen's focus group container. */
export function choiceStepper<T extends string>(
  ui: UiRuntime,
  options: ChoiceStepperOptions<T>,
): HudWidget {
  const choices = options.choices;
  if (choices.length < 2) {
    throw uiErrors.invalidUiArguments({ site: "choiceStepper" }, [{
      path: "choices",
      message: `at least 2 choices (got ${choices.length})`,
    }]);
  }
  const wrap = options.wrap !== false;
  const element = widgetElement(ui, "choiceStepper", "div", "toy-stepper");
  const label = widgetElement(ui, "choiceStepper", "span", "toy-text");
  const id = screensInternal(ui.screens).nextId("toy-stepper");
  label.id = `${id}-label`;
  label.setAttribute("data-toy-text", options.labelKey);
  const control = widgetElement(ui, "choiceStepper", "div", "toy-stepper__control");
  control.setAttribute("role", "slider");
  control.setAttribute("tabindex", "-1");
  control.setAttribute("data-toy-focusable", "");
  control.setAttribute("aria-labelledby", label.id);
  control.setAttribute("aria-orientation", "horizontal");
  control.setAttribute("aria-valuemin", "0");
  control.setAttribute("aria-valuemax", String(choices.length - 1));
  const previous = arrowButton(ui, "toy-stepper__previous", "engine.stepper.previous", "‹", {
    own: `${id}-previous`,
    stepperLabel: label.id,
  });
  const output = widgetElement(ui, "choiceStepper", "output", "toy-stepper__value");
  output.setAttribute("aria-hidden", "true");
  const next = arrowButton(ui, "toy-stepper__next", "engine.stepper.next", "›", {
    own: `${id}-next`,
    stepperLabel: label.id,
  });
  control.append(output);
  element.append(label, previous, control, next);
  const hint = choices.some((choice) => choice.hintKey !== undefined)
    ? widgetElement(ui, "choiceStepper", "span", "toy-text toy-stepper__hint")
    : null;
  if (hint !== null) {
    hint.id = `${id}-hint`;
    hint.toggleAttribute("hidden", true);
    element.append(hint);
  }

  const indexOf = (value: T): number => {
    for (let i = 0; i < choices.length; i++) if (choices[i].value === value) return i;
    return 0;
  };
  // The shown index, advanced at once by a step (two clicks within one Frame step twice) and
  // re-read from the value selector by every render.
  let selected = 0;
  const step = (delta: 1 | -1) => {
    let target = selected + delta;
    if (target < 0 || target >= choices.length) {
      if (!wrap) return;
      target = (target + choices.length) % choices.length;
    }
    selected = target;
    options.onChange(choices[target].value);
  };
  const clicked = (delta: 1 | -1) => () => {
    step(delta);
    const document = ui.document;
    if (document !== null && document.activeElement !== control) control.focus();
  };
  previous.addEventListener("click", clicked(-1));
  next.addEventListener("click", clicked(1));
  // Menu navigation steps the value directly, never through a synthesized arrow click: a click
  // would also be a `confirm` UI sound (M22 §15.3), while a navigated step is a `move`.
  registerValueControl(control, step);

  /** The localization version the shown text was rendered in. */
  let renderedVersion = -1;
  const render = (index: number) => {
    selected = index;
    renderedVersion = ui.localization.version;
    const choice = choices[index];
    const text = ui.localization.t(choice.key);
    output.textContent = text;
    control.setAttribute("aria-valuetext", text);
    control.setAttribute("aria-valuenow", String(index));
    if (choice.lang === undefined) output.removeAttribute("lang");
    else output.setAttribute("lang", choice.lang);
    setDisabled(previous, !wrap && index === 0);
    setDisabled(next, !wrap && index === choices.length - 1);
    if (hint === null) return;
    const hintKey = choice.hintKey;
    hint.toggleAttribute("hidden", hintKey === undefined);
    if (hintKey === undefined) {
      control.removeAttribute("aria-describedby");
      return;
    }
    hint.setAttribute("data-toy-text", hintKey);
    hint.textContent = ui.localization.t(hintKey);
    control.setAttribute("aria-describedby", hint.id);
  };
  // The same index counts as changed after a locale switch, so the text is rendered again.
  const bound = ui.bind((world) => indexOf(options.value(world)), {
    equals: (previous, next) => previous === next && renderedVersion === ui.localization.version,
  });
  selected = bound.value;
  bound.watch(render, { immediate: true });
  return { element, dispose: () => bound.dispose() };
}

/** Sets or removes `disabled` only when it changes. */
function setDisabled(button: UiElement, disabled: boolean): void {
  if (button.hasAttribute("disabled") !== disabled) button.toggleAttribute("disabled", disabled);
}
