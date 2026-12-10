/**
 * `hudBar` (UI-05, M05 contract §12.3; UI-23, M22 §14): `<div class="toy-bar toy-bar--<kind>"
 * role="meter">` with `aria-valuenow` (0–100, written on change), its accessible name from
 * `labelKey`, and a `.toy-bar__fill` child. The fill's length is the registered token
 * `--toy-hud-fill` (0..1) on the fill, drawn as `transform: scaleX(var(--toy-hud-fill))`, so the bar
 * animates without layout; `--toy-bar-value` (M05) on the bar carries the same value. Both are
 * written from the rounded percentage, so they change exactly when `aria-valuenow` does.
 *
 * With `icon`, the bar sits in a plate row `<div class="toy-bar-row toy-hud__plate">[icon][bar]`,
 * and the row is the returned element; without one the bar itself is returned (it has no text,
 * so it needs no plate). Bars have no one-shot motion: a value that drains every Frame would
 * shake or pulse without end; the fill's transition is the motion.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { Selector } from "../../bindings/bound.ts";
import type { UiRuntime } from "../../ui_runtime.ts";
import { bindCompact } from "./hud_motion.ts";
import {
  hudPlate,
  type HudWidget,
  type HudWidgetOptions,
  prependHudIcon,
  widgetElement,
  widgetLabel,
} from "./hud_widget.ts";
import { ensureHudCss } from "./hud_sheet.ts";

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
  const bar = widgetElement(ui, "hudBar", "div", `toy-bar toy-bar--${kind}`);
  ensureHudCss(ui);
  bar.setAttribute("role", "meter");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("data-toy-label", options.labelKey);
  bar.setAttribute("aria-label", ui.localization.t(options.labelKey));
  const fill = widgetElement(ui, "hudBar", "div", "toy-bar__fill");
  fill.setAttribute("aria-hidden", "true");
  bar.append(fill);
  let element = bar;
  const label = widgetLabel(ui, "bar", options.label);
  const disposers: (() => void)[] = [];
  if (options.icon !== undefined) {
    element = hudPlate(ui, "hudBar", "div", "toy-bar-row");
    element.append(bar);
    prependHudIcon(ui, "hudBar", element, options.icon);
    disposers.push(bindCompact(ui, element, label));
  }
  const percent = (world: World) => {
    const value = options.value(world);
    return Number.isFinite(value) ? Math.round(Math.min(1, Math.max(0, value)) * 100) : 0;
  };
  const now = ui.attribute(bar, "aria-valuenow", percent, { label });
  const fraction = (world: World) => percent(world) / 100;
  const length = ui.styleVariable(bar, "--toy-bar-value", fraction, { label: `${label}.fill` });
  const hudFill = ui.styleVariable(fill, "--toy-hud-fill", fraction, {
    label: `${label}.hudFill`,
  });
  disposers.push(() => now.dispose(), () => length.dispose(), () => hudFill.dispose());
  return {
    element,
    dispose() {
      for (let i = disposers.length - 1; i >= 0; i--) disposers[i]();
    },
  };
}
