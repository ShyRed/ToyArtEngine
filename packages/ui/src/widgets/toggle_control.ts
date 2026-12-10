/**
 * The toggle control (M16 contract §17.2, UI-15): a labelled `role="switch"` button, focusable in
 * Screen focus groups. Styled by the UI Theme (`.toy-toggle`).
 *
 * The button holds its label (`.toy-text`, so the label is the switch's accessible name) and an
 * `aria-hidden` track with a thumb. A click (pointer, Enter/Space, menuConfirm on keyboard or
 * gamepad) calls `onChange` with the opposite of the shown state; one Bound over the value writes
 * `aria-checked`.
 *
 * @module
 */

import type { Selector } from "../bindings/bound.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import { ensureControlCss } from "./controls_css.ts";
import { type HudWidget, widgetElement } from "./hud/hud_widget.ts";

/** Options of {@link toggleControl}. */
export interface ToggleControlOptions {
  /** String Table key of the label. */
  readonly labelKey: string;
  /** The current state (a Bound Value selector). */
  readonly value: Selector<boolean>;
  /** Called with the new state on every change. */
  onChange(on: boolean): void;
}

/** A toggle control; TAE9403 without a document. */
export function toggleControl(ui: UiRuntime, options: ToggleControlOptions): HudWidget {
  const element = widgetElement(ui, "toggleControl", "button", "toy-button toy-toggle");
  element.setAttribute("type", "button");
  element.setAttribute("role", "switch");
  element.setAttribute("aria-checked", "false");
  const label = widgetElement(ui, "toggleControl", "span", "toy-text");
  label.setAttribute("data-toy-text", options.labelKey);
  const track = widgetElement(ui, "toggleControl", "span", "toy-toggle__track");
  track.setAttribute("aria-hidden", "true");
  track.append(widgetElement(ui, "toggleControl", "span", "toy-toggle__thumb"));
  element.append(label, track);
  ensureControlCss(ui);

  // The shown state, flipped at once by a click (two clicks within one Frame flip twice).
  let shown = false;
  element.addEventListener("click", () => {
    shown = !shown;
    options.onChange(shown);
  });
  const bound = ui.bind((world) => options.value(world) === true);
  shown = bound.value;
  bound.watch((on) => {
    shown = on;
    element.setAttribute("aria-checked", on ? "true" : "false");
  }, { immediate: true });
  return { element, dispose: () => bound.dispose() };
}
