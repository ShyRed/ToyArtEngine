/**
 * `hudBar` (UI-05, M05 contract §12.3): `<div class="toy-bar toy-bar--<kind>" role="meter">` with
 * `aria-valuenow` (0–100, written on change), its accessible name from `labelKey`, and an
 * outlined `.toy-bar__fill` whose length is the custom property `--toy-bar-value` (0..1, written
 * from the same rounded percentage, so it changes exactly when `aria-valuenow` does).
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { Selector } from "../../bindings/bound.ts";
import type { UiRuntime } from "../../ui_runtime.ts";
import { type HudWidget, type HudWidgetOptions, widgetElement, widgetLabel } from "./hud_widget.ts";

/** A bar for a 0..1 value. */
export function hudBar(
  ui: UiRuntime,
  options: HudWidgetOptions & {
    /** 0..1 (clamped). */
    readonly value: Selector<number>;
    readonly labelKey: string;
    readonly kind?: "primary" | "success" | "warning" | "danger";
  },
): HudWidget {
  const kind = options.kind ?? "primary";
  const element = widgetElement(ui, "hudBar", "div", `toy-bar toy-bar--${kind}`);
  element.setAttribute("role", "meter");
  element.setAttribute("aria-valuemin", "0");
  element.setAttribute("aria-valuemax", "100");
  element.setAttribute("data-toy-label", options.labelKey);
  element.setAttribute("aria-label", ui.localization.t(options.labelKey));
  const fill = widgetElement(ui, "hudBar", "div", "toy-bar__fill");
  fill.setAttribute("aria-hidden", "true");
  element.append(fill);
  const percent = (world: World) => {
    const value = options.value(world);
    return Number.isFinite(value) ? Math.round(Math.min(1, Math.max(0, value)) * 100) : 0;
  };
  const label = widgetLabel(ui, "bar", options.label);
  const now = ui.attribute(element, "aria-valuenow", percent, { label });
  const length = ui.styleVariable(element, "--toy-bar-value", (world) => percent(world) / 100, {
    label: `${label}.fill`,
  });
  return {
    element,
    dispose() {
      now.dispose();
      length.dispose();
    },
  };
}
