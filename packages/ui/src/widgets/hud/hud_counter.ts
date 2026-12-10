/**
 * `hudCounter` (UI-05, M05 contract §12.3; UI-23, M22 §14): `<div class="toy-counter toy-panel
 * toy-hud__plate">[icon]<span class="toy-counter__value toy-hud__value">…</span></div>`, the text
 * from a message with `{count}` and `{max}`. One text writer (labelled with the `label` option)
 * writes the value only when the shown count, the maximum or the locale changed. No live-region
 * role: `announce: "settled"` speaks the full text through `ui.announce` once the value has not
 * changed for 1 s of real time.
 *
 * Since M22 the shown count counts up to a new value over `HUD_COUNT_UP_S` (at once under reduced
 * motion), a changed value pulses, and a rising one bumps the icon (a pickup). With an icon, the
 * compact variant (`data-toy-compact="true"`) shows the icon and the bare count
 * (`.toy-hud__compact-value`, empty outside the compact variant) instead of the message.
 *
 * @module
 */

import type { Selector } from "../../bindings/bound.ts";
import type { MessageArgSelectors } from "../../localization/localization.ts";
import type { UiRuntime } from "../../ui_runtime.ts";
import {
  bindCompact,
  coarsePointer,
  CountUp,
  hudClock,
  HudMotion,
  isCompactHud,
} from "./hud_motion.ts";
import {
  hudPlate,
  type HudWidget,
  type HudWidgetOptions,
  messageSelector,
  prependHudIcon,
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
    /**
     * Screen-reader announcements of the value. "off" (default): no live region, because a value
     * changing every Tick would flood screen readers. "settled": `ui.announce` of the full text once
     * the value has not changed for 1 s of real time (TUNED).
     */
    readonly announce?: "off" | "settled";
  },
): HudWidget {
  const element = hudPlate(ui, "hudCounter", "div", "toy-counter toy-panel");
  const value = widgetElement(ui, "hudCounter", "span", "toy-counter__value toy-hud__value");
  element.append(value);
  const icon = prependHudIcon(ui, "hudCounter", element, options.icon);
  const label = widgetLabel(ui, "counter", options.label);
  const disposers: (() => void)[] = [];

  // The target count: a change pulses the value, a rise also bumps the icon (a pickup).
  const valueMotion = new HudMotion(value, hudClock(ui));
  const iconMotion = icon === null ? null : new HudMotion(icon, hudClock(ui));
  const target = ui.bind(options.count, { label: `${label}.target` });
  target.watch((now, before) => {
    valueMotion.play("pulse");
    if (iconMotion !== null && now > before) iconMotion.play("bump");
  });
  disposers.push(() => target.dispose());

  // The shown count: stepped once per flush toward the target (registered before its readers).
  const countUp = new CountUp();
  const shown = ui.bind(
    (world) => {
      // A Frame without real time (a headless `game.step`) cannot animate: it shows the target.
      const delta = world.resource("time").realDelta;
      return countUp.step(target.value, delta, ui.reduceMotion || delta <= 0);
    },
    { label: `${label}.shown` },
  );
  disposers.push(() => shown.dispose());
  const shownCount: Selector<number> = () => shown.value;
  const key = options.key;
  const args: MessageArgSelectors = options.max === undefined
    ? { count: shownCount }
    : { count: shownCount, max: options.max };
  const text = ui.text(value, messageSelector(ui, () => key, args), { label });
  disposers.push(() => text.dispose());

  if (icon !== null) {
    const compactValue = widgetElement(ui, "hudCounter", "span", "toy-hud__compact-value");
    compactValue.setAttribute("aria-hidden", "true");
    element.append(compactValue);
    const max = options.max;
    const compact: Selector<string> = max === undefined
      ? () => String(shown.value)
      : compactSelector(() => shown.value, max);
    // Empty while the full message shows, so the counter's text is what the Player sees.
    const compactText = ui.text(
      compactValue,
      (world) => isCompactHud(ui.theme.textScale, coarsePointer(ui)) ? compact(world) : "",
      { label: `${label}.compactValue` },
    );
    disposers.push(() => compactText.dispose(), bindCompact(ui, element, label));
  }

  const dispose = () => {
    for (let i = disposers.length - 1; i >= 0; i--) disposers[i]();
  };
  if (options.announce !== "settled") return { element, dispose };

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
  disposers.push(() => settled.dispose());
  return { element, dispose };
}

/** "count/max", formatted only when either changed (a steady value allocates nothing). */
function compactSelector(count: () => number, max: Selector<number>): Selector<string> {
  let lastCount = Number.NaN;
  let lastMax = Number.NaN;
  let text = "";
  return (world) => {
    const currentCount = count();
    const currentMax = max(world);
    if (currentCount === lastCount && currentMax === lastMax) return text;
    lastCount = currentCount;
    lastMax = currentMax;
    text = `${currentCount}/${currentMax}`;
    return text;
  };
}
