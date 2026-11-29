/**
 * `hudTimer` (UI-05, M05 contract §12.3): `<div class="toy-timer toy-hud-text" role="timer">`
 * with seconds written as m:ss (h:mm:ss above an hour), re-written only when the shown text
 * changes (whole seconds), and its accessible name from `labelKey`.
 *
 * @module
 */

import type { Selector } from "../../bindings/bound.ts";
import type { UiRuntime } from "../../ui_runtime.ts";
import { type HudWidget, type HudWidgetOptions, widgetElement, widgetLabel } from "./hud_widget.ts";

/** Two digits (minutes and seconds below ten get a leading zero). */
const pad = (value: number) => (value < 10 ? `0${value}` : String(value));

/** m:ss, or h:mm:ss from one hour on (negative and non-finite values show as 0:00). */
export function formatTimer(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = pad(total % 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${rest}` : `${minutes}:${rest}`;
}

/** A timer. */
export function hudTimer(
  ui: UiRuntime,
  options: HudWidgetOptions & {
    /** Seconds to show; written as m:ss (h:mm:ss above an hour), re-written only when the shown text changes. */
    readonly seconds: Selector<number>;
    readonly labelKey: string;
  },
): HudWidget {
  const element = widgetElement(ui, "hudTimer", "div", "toy-timer toy-hud-text");
  element.setAttribute("role", "timer");
  element.setAttribute("data-toy-label", options.labelKey);
  element.setAttribute("aria-label", ui.localization.t(options.labelKey));
  let shownSecond = Number.NaN;
  let shown = "";
  const bound = ui.text(element, (world) => {
    const seconds = options.seconds(world);
    const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    if (whole !== shownSecond) {
      shownSecond = whole;
      shown = formatTimer(whole);
    }
    return shown;
  }, { label: widgetLabel(ui, "timer", options.label) });
  return { element, dispose: () => bound.dispose() };
}
