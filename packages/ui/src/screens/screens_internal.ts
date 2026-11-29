/**
 * The internal seam between the Screens part and its siblings inside `@toyart/ui` (the loading
 * screen, dialogs, the Choice Stepper): `ui.screens` carries one symbol-keyed object with the
 * per-runtime services they need, so no part needs a composition change and no state is
 * module-global (I8). Not exported from `mod.ts`; not for Game code.
 *
 * @module
 */

import type { UiElement } from "../dom/ui_dom.ts";
import type { ScreenStack } from "./screen_stack.ts";

/** The key of the internal seam on the ScreenStack object (a constant, not state). */
export const SCREENS_INTERNAL: unique symbol = Symbol("toyart.ui.screensInternal");

/** Per-runtime services of the Screens part for the other ui parts. */
export interface ScreensInternal {
  /**
   * The loading screen became visible (`element`, the slot's last child: Screens insert their
   * roots before it, every Screen root turns inert, navigation stops) or went away (`null`).
   */
  setLoadingBlock(element: UiElement | null): void;
  /** Re-focuses the top Screen's last focused item (after the loading screen hid). */
  refocusTop(): void;
  /** A per-runtime unique element id: `<prefix>-<n>` (Choice Stepper labels, Screen titles). */
  nextId(prefix: string): string;
}

/** A ScreenStack object that carries the internal seam. */
export interface ScreenStackWithInternal extends ScreenStack {
  readonly [SCREENS_INTERNAL]: ScreensInternal;
}

/** The internal seam of `ui.screens` (TypeError when the stack is not the ui runtime's own). */
export function screensInternal(screens: ScreenStack): ScreensInternal {
  const internal = (screens as Partial<ScreenStackWithInternal>)[SCREENS_INTERNAL];
  if (internal === undefined) {
    throw new TypeError("screensInternal: not the ScreenStack of a @toyart/ui runtime.");
  }
  return internal;
}
