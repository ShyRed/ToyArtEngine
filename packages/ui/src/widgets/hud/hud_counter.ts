/**
 * `hudCounter` (UI-05, M05 contract §12.3): `<div class="toy-counter toy-panel">[icon]<span
 * class="toy-counter__value">…</span></div>`, the text from a message with `{count}` and `{max}`.
 * One text writer (labelled with the `label` option) writes the value only when the count, the
 * maximum or the locale changed. No live-region role: `announce: "settled"` speaks the full text
 * through `ui.announce` once the value has not changed for 1 s of real time.
 *
 * @module
 */

import type { Selector } from "../../bindings/bound.ts";
import type { UiNode } from "../../dom/ui_dom.ts";
import type { MessageArgSelectors } from "../../localization/localization.ts";
import type { UiRuntime } from "../../ui_runtime.ts";
import {
  type HudWidget,
  type HudWidgetOptions,
  messageSelector,
  widgetElement,
  widgetLabel,
} from "./hud_widget.ts";

/** Seconds of real time without a change before a "settled" counter is announced (TUNED). */
export const COUNTER_SETTLE_S = 1;

/** A counter: a message with {count} and optionally {max}. */
export function hudCounter(
  ui: UiRuntime,
  options: HudWidgetOptions & {
    /** Message with arguments {count} and {max} (max only when given), e.g. "hud.parts". */
    readonly key: string;
    readonly count: Selector<number>;
    readonly max?: Selector<number>;
    /** Optional icon node (a <toy-glyph> or an SVG) shown before the text. */
    readonly icon?: UiNode;
    /**
     * Screen-reader announcements of the value. "off" (default): no live region, because a value
     * changing every Tick would flood screen readers. "settled": `ui.announce` of the full text once
     * the value has not changed for 1 s of real time (TUNED).
     */
    readonly announce?: "off" | "settled";
  },
): HudWidget {
  const element = widgetElement(ui, "hudCounter", "div", "toy-counter toy-panel");
  const value = widgetElement(ui, "hudCounter", "span", "toy-counter__value");
  if (options.icon !== undefined) element.append(options.icon);
  element.append(value);
  const key = options.key;
  const args: MessageArgSelectors = options.max === undefined
    ? { count: options.count }
    : { count: options.count, max: options.max };
  const label = widgetLabel(ui, "counter", options.label);
  const text = ui.text(value, messageSelector(ui, () => key, args), { label });
  if (options.announce !== "settled") return { element, dispose: () => text.dispose() };

  // "settled": a change of the text (read from the text Bound, registered earlier, so it holds
  // this flush's value) re-arms the quiet timer; 1 s of real time later the text is announced.
  let seen = text.value;
  let pending = false;
  let quiet = 0;
  let announced = 0;
  const settled = ui.bind((world) => {
    if (text.value !== seen) {
      seen = text.value;
      pending = true;
      quiet = 0;
      return announced;
    }
    if (!pending) return announced;
    quiet += world.resource("time").realDelta;
    if (quiet + 1e-9 < COUNTER_SETTLE_S) return announced;
    pending = false;
    announced += 1;
    return announced;
  }, { label: `${label}.settled` });
  settled.watch(() => ui.announce(String(text.value)));
  return {
    element,
    dispose() {
      settled.dispose();
      text.dispose();
    },
  };
}
