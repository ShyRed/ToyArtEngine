/**
 * The menu list (M16 contract §17.2, UI-04): a vertical list of buttons for menus (main menu,
 * pause), focusable in Screen focus groups. Styled by the UI Theme (`.toy-menu-list`).
 *
 * @module
 */

import type { Selector } from "../bindings/bound.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import type { HudWidget } from "./hud/hud_widget.ts";

/** One item of a {@link menuList}. */
export interface MenuListItem {
  readonly id: string;
  /** String Table key of the button's label. */
  readonly labelKey: string;
  /** Disables the button while true. */
  readonly disabled?: Selector<boolean>;
}

/** Options of {@link menuList}. */
export interface MenuListOptions {
  /** At least one item. */
  readonly items: readonly MenuListItem[];
  /** Called with the id of the pressed item. */
  onPress(id: string): void;
}

/** A menu list; TAE9410 when empty, TAE9403 without a document. */
export function menuList(_ui: UiRuntime, _options: MenuListOptions): HudWidget {
  throw new Error("not implemented: menuList");
}
