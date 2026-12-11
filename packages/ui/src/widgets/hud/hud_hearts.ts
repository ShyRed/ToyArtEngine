/**
 * `hudHearts` (UI-05, M05 contract §12.3): `<div class="toy-hearts" role="img" aria-label="…">`
 * with one `.toy-heart[data-fill="full"|"half"|"empty"]` per heart. Health is shown in half hearts
 * (rounded down, so 2.75 shows 2.5: two full, one half); each heart's fill is written only when it
 * changes, and the hearts are rebuilt only when the maximum changes.
 *
 * Since M22 (§14) the hearts sit on a plate (`toy-hud__plate`) after an optional icon; losing
 * health shakes the row (`translateX(±3px)`, three cycles) and gaining it pulses the row, both
 * a 120 ms blink under reduced motion.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { Selector } from "../../bindings/bound.ts";
import type { UiElement } from "../../dom/ui_dom.ts";
import type { UiRuntime } from "../../ui_runtime.ts";
import { bindCompact, hudClock, HudMotion } from "./hud_motion.ts";
import {
  hudPlate,
  type HudWidget,
  type HudWidgetOptions,
  prependHudIcon,
  widgetElement,
  widgetLabel,
} from "./hud_widget.ts";

/** Most hearts drawn (a larger maximum is clamped, TUNED). */
const MAX_HEARTS = 40;

/** The fill of heart `index` (0-based) for a health of `halves` half hearts. */
export function heartFill(halves: number, index: number): "full" | "half" | "empty" {
  if (halves >= 2 * index + 2) return "full";
  return halves === 2 * index + 1 ? "half" : "empty";
}

/** Hearts for a health value out of a maximum. */
export function hudHearts(
  ui: UiRuntime,
  options: HudWidgetOptions & {
    /** Health in hearts; halves render as half hearts (2.5 → two full, one half). */
    readonly value: Selector<number>;
    readonly max: Selector<number>;
    /** aria-label message with {value} and {max}. Default "engine.hud.hearts". */
    readonly labelKey?: string;
  },
): HudWidget {
  const element = hudPlate(ui, "hudHearts", "div", "toy-hearts");
  element.setAttribute("role", "img");
  prependHudIcon(ui, "hudHearts", element, options.icon);
  const motion = new HudMotion(element, hudClock(ui));
  const hearts: UiElement[] = [];
  const fills: string[] = [];
  const maxHearts = (world: World) => {
    const max = options.max(world);
    return Number.isFinite(max) ? Math.min(MAX_HEARTS, Math.max(0, Math.ceil(max))) : 0;
  };
  const halvesOf = (world: World) => {
    const value = options.value(world);
    if (!Number.isFinite(value)) return 0;
    return Math.min(2 * maxHearts(world), Math.max(0, Math.floor(value * 2 + 1e-9)));
  };

  const writeFills = (halves: number) => {
    for (let i = 0; i < hearts.length; i++) {
      const fill = heartFill(halves, i);
      if (fills[i] === fill) continue;
      fills[i] = fill;
      hearts[i].setAttribute("data-fill", fill);
    }
  };
  const label = widgetLabel(ui, "hearts", options.label);
  // Registered first, so a new maximum rebuilds the hearts before the fills are written.
  const count = ui.bind(maxHearts, { label: `${label}.max` });
  count.watch((total) => {
    while (hearts.length > total) {
      hearts.pop()!.remove();
      fills.pop();
    }
    while (hearts.length < total) {
      const heart = widgetElement(ui, "hudHearts", "span", "toy-heart");
      heart.setAttribute("aria-hidden", "true");
      hearts.push(heart);
      fills.push("");
      element.append(heart);
    }
    writeFills(halves.value);
  }, { immediate: true });
  const halves = ui.bind(halvesOf, { label });
  halves.watch(writeFills, { immediate: true });
  halves.watch((now, before) => motion.play(now < before ? "shake" : "pulse"));
  const removeCompact = bindCompact(ui, element, label);
  // The label reads the two integer Bounds above (registered earlier, so they hold this flush's
  // values) and formats only when one of them or the locale changed: a fractional argument
  // selector (`halves / 2`) would box a number on every flush (PERF-05).
  const labelKey = options.labelKey ?? "engine.hud.hearts";
  let labelHalves = -1;
  let labelMax = -1;
  let labelVersion = -1;
  let labelText = "";
  const ariaLabel = ui.attribute(element, "aria-label", () => {
    const version = ui.localization.version;
    if (halves.value === labelHalves && count.value === labelMax && version === labelVersion) {
      return labelText;
    }
    labelHalves = halves.value;
    labelMax = count.value;
    labelVersion = version;
    labelText = ui.localization.t(labelKey, { value: labelHalves / 2, max: labelMax });
    return labelText;
  });
  return {
    element,
    dispose() {
      count.dispose();
      halves.dispose();
      ariaLabel.dispose();
      removeCompact();
    },
  };
}
