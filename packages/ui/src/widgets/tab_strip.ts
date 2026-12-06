/**
 * The tab strip (M16 contract §17.2, UI-15): a `role="tablist"` of tabs, one selected, focusable in
 * Screen focus groups. Styled by the UI Theme (`.toy-tabs`).
 *
 * @module
 */

import type { Selector } from "../bindings/bound.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import type { HudWidget } from "./hud/hud_widget.ts";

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
  _ui: UiRuntime,
  _options: TabStripOptions<T>,
): HudWidget {
  throw new Error("not implemented: tabStrip");
}
