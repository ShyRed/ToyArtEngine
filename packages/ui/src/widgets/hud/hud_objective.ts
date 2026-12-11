/**
 * `hudObjective` (UI-05, M05 contract §12.3): `<div class="toy-objective toy-panel">` with the
 * current objective message (key and arguments from selectors), re-formatted only when the key,
 * an argument or the locale changed, and `hidden` while the key selector returns null.
 *
 * Since M22 (§14) the objective is a plate (`toy-hud__plate`) with an optional icon; a new
 * objective pulses it.
 *
 * @module
 */

import type { Selector } from "../../bindings/bound.ts";
import type { MessageArgSelectors } from "../../localization/localization.ts";
import type { UiRuntime } from "../../ui_runtime.ts";
import { bindCompact, hudClock, HudMotion } from "./hud_motion.ts";
import {
  hudPlate,
  type HudWidget,
  type HudWidgetOptions,
  messageSelector,
  prependHudIcon,
  widgetElement,
  widgetLabel,
} from "./hud_widget.ts";

/** The current objective. */
export function hudObjective(
  ui: UiRuntime,
  options: HudWidgetOptions & {
    /** Message key of the current objective, or null to hide. */
    readonly key: Selector<string | null>;
    readonly args?: MessageArgSelectors;
  },
): HudWidget {
  const element = hudPlate(ui, "hudObjective", "div", "toy-objective toy-panel");
  const value = widgetElement(ui, "hudObjective", "span", "toy-text");
  element.append(value);
  prependHudIcon(ui, "hudObjective", element, options.icon);
  const label = widgetLabel(ui, "objective", options.label);
  const text = ui.text(value, messageSelector(ui, options.key, options.args), { label });
  const motion = new HudMotion(element, hudClock(ui));
  const key = ui.bind(options.key, { label: `${label}.key` });
  key.watch((now) => {
    if (now !== null) motion.play("pulse");
  });
  const removeCompact = bindCompact(ui, element, label);
  const hidden = ui.hidden(element, (world) => options.key(world) === null, {
    label: `${label}.hidden`,
  });
  return {
    element,
    dispose() {
      text.dispose();
      hidden.dispose();
      key.dispose();
      removeCompact();
    },
  };
}
