/**
 * Plugin "demoUi": the demo's HUD and pause menu on the engine's Overlay.
 *
 * - the parts counter (top right, HUD kit v2 with a gear icon), the controls hint (a dialogue box
 *   at the bottom for the first seconds of play) and, on the windowsill, "Thanks for playing" once
 *   the wind-up key is found;
 * - `ui.screens.openOn("pause", pauseMenu)`: Escape or gamepad Start opens the pause menu, and a
 *   touch pause button appears on phones.
 *
 * The title Screen is not opened here: `main.ts` pushes it before `game.start()`, so the Game
 * starts frozen behind it. The Plugin is added by the page (and by UI tests with a fake document),
 * not by the Project Definition, because HUD widgets need a document to create their elements.
 *
 * @module
 */

import { definePlugin, type Plugin, type ScreenDefinition } from "@toyart/engine";
import { mountPartsCounter } from "./parts_counter.ts";
import { createPauseMenu, type QualityChoice } from "./pause_menu.ts";
import { mountPlayHint } from "./play_hint.ts";
import { mountThanksBanner } from "./thanks_banner.ts";
import { titleScreen } from "./title_screen.ts";

/** Options of {@link createDemoUiPlugin}. */
export interface DemoUiOptions {
  /** The quality the Game runs while the Player has not picked one (the page reads its renderer). */
  readonly currentQuality?: () => QualityChoice;
  /** The title Screen "Back to title" opens (the page's has the live backdrop); default {@link titleScreen}. */
  readonly titleScreen?: ScreenDefinition;
}

/** Creates Plugin "demoUi". */
export function createDemoUiPlugin(options: DemoUiOptions = {}): Plugin {
  const pauseMenu = createPauseMenu({
    titleScreen: options.titleScreen ?? titleScreen,
    currentQuality: options.currentQuality,
  });
  return definePlugin({
    name: "demoUi",
    doc:
      "The demo's HUD (parts counter, controls hint, the closing thanks) and its pause menu on Escape / Start.",
    setup(world) {
      const ui = world.resource("ui");
      const removeCounter = mountPartsCounter(ui);
      const removeHint = mountPlayHint(ui);
      const removeThanks = mountThanksBanner(ui);
      const stopPause = ui.screens.openOn("pause", pauseMenu);
      return () => {
        stopPause();
        removeThanks();
        removeHint();
        removeCounter();
      };
    },
  });
}
