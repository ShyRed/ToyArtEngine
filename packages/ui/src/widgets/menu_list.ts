/**
 * The menu list (M16 contract §17.2, UI-04): a vertical list of buttons for menus (main menu,
 * pause), focusable in Screen focus groups. Styled by the UI Theme (`.toy-menu-list`).
 *
 * Structure: `<ul class="toy-list toy-menu-list" role="list">` with one `<li>` per item holding a
 * `<button class="toy-button" data-toy-action="<id>">` whose text is the item's String Table key.
 * The first button starts with `tabindex="0"` (the focus group's start). Declare the list as a
 * focus group (`host.focusGroup(list.element)`); menuUp/menuDown move, menuConfirm, Enter, Space
 * and a click press. An item with a `disabled` selector gets one Bound that toggles `disabled`
 * (a disabled button is no focus group item and cannot be pressed).
 *
 * Since M22 (§13.1) an item may name an icon: its button then holds a `<toy-icon>` and the label
 * in `<span class="toy-button__label">` (which carries the `data-toy-text`), and gets
 * `toy-button--icon`. The first item carries `data-toy-default-focus` (§13.4).
 *
 * @module
 */

import type { Selector } from "../bindings/bound.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import { controlErrors } from "./control_errors.ts";
import { ensureControlCss } from "./controls_css.ts";
import { type HudWidget, widgetElement } from "./hud/hud_widget.ts";

/** One item of a {@link menuList}. */
export interface MenuListItem {
  readonly id: string;
  /** String Table key of the button's label. */
  readonly labelKey: string;
  /** Disables the button while true. */
  readonly disabled?: Selector<boolean>;
  /** Since M22: an icon name of the sprite (`<toy-icon name>`, §5.3) shown before the label. */
  readonly icon?: string;
}

/** Options of {@link menuList}. */
export interface MenuListOptions {
  /** At least one item. */
  readonly items: readonly MenuListItem[];
  /** Called with the id of the pressed item. */
  onPress(id: string): void;
}

/** A menu list; TAE9410 when empty, TAE9403 without a document. */
export function menuList(ui: UiRuntime, options: MenuListOptions): HudWidget {
  const items = options.items;
  if (items.length === 0) {
    throw controlErrors.invalidControlOptions({
      control: "menuList",
      problem: "at least one item is needed",
    });
  }
  const element = widgetElement(ui, "menuList", "ul", "toy-list toy-menu-list");
  element.setAttribute("role", "list");
  ensureControlCss(ui);
  const disposers: (() => void)[] = [];
  items.forEach((item, index) => {
    const button = widgetElement(ui, "menuList", "button", "toy-button");
    button.setAttribute("type", "button");
    button.setAttribute("data-toy-action", item.id);
    if (item.icon === undefined) {
      button.setAttribute("data-toy-text", item.labelKey);
    } else {
      button.classList.add("toy-button--icon");
      const icon = ui.document!.createElement("toy-icon");
      icon.setAttribute("name", item.icon);
      icon.setAttribute("aria-hidden", "true");
      const label = widgetElement(ui, "menuList", "span", "toy-button__label");
      label.setAttribute("data-toy-text", item.labelKey);
      button.append(icon, label);
    }
    button.setAttribute("tabindex", index === 0 ? "0" : "-1");
    if (index === 0) button.setAttribute("data-toy-default-focus", "");
    button.addEventListener("click", () => {
      if (!button.hasAttribute("disabled")) options.onPress(item.id);
    });
    const disabled = item.disabled;
    if (disabled !== undefined) {
      const bound = ui.bind((world) => disabled(world) === true);
      bound.watch((off) => {
        if (button.hasAttribute("disabled") !== off) button.toggleAttribute("disabled", off);
      }, { immediate: true });
      disposers.push(() => bound.dispose());
    }
    const row = widgetElement(ui, "menuList", "li", "");
    row.removeAttribute("class");
    row.append(button);
    element.append(row);
  });
  return { element, dispose: () => disposers.forEach((dispose) => dispose()) };
}
