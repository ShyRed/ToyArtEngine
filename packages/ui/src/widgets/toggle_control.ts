/**
 * The toggle control (M16 contract §17.2, UI-15): a labelled `role="switch"` button, focusable in
 * Screen focus groups. Styled by the UI Theme (`.toy-toggle`).
 *
 * @module
 */

import type { Selector } from "../bindings/bound.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import type { HudWidget } from "./hud/hud_widget.ts";

/** Options of {@link toggleControl}. */
export interface ToggleControlOptions {
  /** String Table key of the label. */
  readonly labelKey: string;
  /** The current state (a Bound Value selector). */
  readonly value: Selector<boolean>;
  /** Called with the new state on every change. */
  onChange(on: boolean): void;
}

/** A toggle control; TAE9403 without a document. */
export function toggleControl(_ui: UiRuntime, _options: ToggleControlOptions): HudWidget {
  throw new Error("not implemented: toggleControl");
}
