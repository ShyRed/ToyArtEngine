/**
 * The tab strip (M16 contract §17.2, UI-15): a `role="tablist"` of tabs, one selected, focusable in
 * Screen focus groups. Styled by the UI Theme (`.toy-tabs`).
 *
 * Each tab is a `<button role="tab">` (`.toy-tab`, `data-toy-tab="<id>"`, an id of the form
 * `toy-tabs-<n>-<id>` a tab panel can name in `aria-labelledby`). Declare the strip as a horizontal
 * focus group (`host.focusGroup(strip.element, { orientation: "horizontal" })`): menuLeft/menuRight
 * move focus between tabs, and a tab that receives focus is selected (automatic activation), so
 * keyboard, gamepad and pointer all select with one press. A click selects too. One Bound over the
 * value writes `aria-selected` and the roving `tabindex` (the selected tab is the group's start).
 *
 * @module
 */

import type { Selector } from "../bindings/bound.ts";
import type { UiElement } from "../dom/ui_dom.ts";
import { screensInternal } from "../screens/screens_internal.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import { controlErrors } from "./control_errors.ts";
import { ensureControlCss } from "./controls_css.ts";
import { type HudWidget, widgetElement } from "./hud/hud_widget.ts";

/** One tab of a {@link tabStrip}. */
export interface TabStripTab<T extends string> {
  readonly id: T;
  /** String Table key of the tab's label. */
  readonly labelKey: string;
}

/** Options of {@link tabStrip}. */
export interface TabStripOptions<T extends string> {
  /** At least 2 tabs. */
  readonly tabs: readonly TabStripTab<T>[];
  /** The selected tab (a Bound Value selector). */
  readonly value: Selector<T>;
  /** Called with the tab the Player selected. */
  onChange(id: T): void;
}

/** A tab strip; TAE9410 with fewer than 2 tabs, TAE9403 without a document. */
export function tabStrip<T extends string>(
  ui: UiRuntime,
  options: TabStripOptions<T>,
): HudWidget {
  const tabs = options.tabs;
  if (tabs.length < 2) {
    throw controlErrors.invalidControlOptions({
      control: "tabStrip",
      problem: `at least 2 tabs are needed (got ${tabs.length})`,
    });
  }
  const element = widgetElement(ui, "tabStrip", "div", "toy-tabs");
  element.setAttribute("role", "tablist");
  element.setAttribute("aria-orientation", "horizontal");
  const prefix = screensInternal(ui.screens).nextId("toy-tabs");
  ensureControlCss(ui);

  let shown: T = tabs[0].id;
  const select = (id: T) => {
    if (id === shown) return;
    shown = id;
    options.onChange(id);
  };
  const buttons: UiElement[] = tabs.map((tab) => {
    const button = widgetElement(ui, "tabStrip", "button", "toy-button toy-tab");
    button.id = `${prefix}-${tab.id}`;
    button.setAttribute("type", "button");
    button.setAttribute("role", "tab");
    button.setAttribute("data-toy-tab", tab.id);
    button.setAttribute("data-toy-text", tab.labelKey);
    button.addEventListener("click", () => select(tab.id));
    button.addEventListener("focusin", () => select(tab.id));
    element.append(button);
    return button;
  });

  const indexOf = (id: T): number => {
    for (let i = 0; i < tabs.length; i++) if (tabs[i].id === id) return i;
    return 0;
  };
  const render = (index: number) => {
    shown = tabs[index].id;
    for (let i = 0; i < buttons.length; i++) {
      const selected = i === index;
      buttons[i].setAttribute("aria-selected", selected ? "true" : "false");
      buttons[i].setAttribute("tabindex", selected ? "0" : "-1");
    }
  };
  const bound = ui.bind((world) => indexOf(options.value(world)));
  // Rendered now, not in the next flush: the focus group declared next starts at the selected tab.
  render(bound.value);
  bound.watch(render);
  return { element, dispose: () => bound.dispose() };
}
