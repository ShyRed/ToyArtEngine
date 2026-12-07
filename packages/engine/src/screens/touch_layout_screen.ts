/**
 * Default Screen `engine.menu.touchLayout` (INP-15; M18 contract §12.4): customise the touch
 * controls of the current Perspective. The Screen is not modal and sits in the `center` slot, so
 * the touch controls below it stay draggable; its panel (`touch_layout/touch_layout_view.ts`) and
 * the touch runtime load on demand when it opens, so neither weighs on a Game that never opens it.
 * Opened from the Controls tab of the settings Screen when touch controls are visible.
 *
 * @module
 */

import { defineScreen, type ScreenDefinition } from "@toyart/ui";
import { screenElement, screensContextOf, screenTitle } from "./screen_context.ts";

/** The touch layout Screen. */
export const TOUCH_LAYOUT_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.touchLayout",
  doc: "Customise touch controls: move, resize, fade and mirror them; Reset and Done.",
  labelKey: "engine.menu.touchLayout",
  modal: false,
  slot: "center",
  mount(host) {
    const ui = host.ui;
    const settings = screensContextOf(host.world).host.settings;
    const body = screenElement(ui, "div", "toy-touch-layout");
    host.element.append(screenTitle(ui, "engine.menu.touchLayout.title"), body);
    let open = true;
    let disposeView: (() => void) | null = null;
    import("./touch_layout/touch_layout_view.ts")
      .then((view) => view.mountTouchLayoutView(host, body, settings))
      .then((dispose) => {
        if (open) disposeView = dispose;
        else dispose();
      });
    return {
      dispose() {
        open = false;
        disposeView?.();
        disposeView = null;
      },
    };
  },
});
