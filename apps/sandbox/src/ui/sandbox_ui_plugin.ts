/**
 * The sandbox UI Plugin (M05 contract §16.6): the HUD (gear counter and hearts), the pause Screen
 * on Escape / gamepad Start (`ui.screens.openOn("pause", pauseScreen)`, which also mounts the touch
 * pause button), the goal prompt and speech bubble, and the `coinStress` Console Command with its
 * Tick System.
 *
 * `main.ts` adds it on the single-Game page only, and only without `?ui=0`: screenshot e2e tests
 * pass `ui=0`, the split view never adds it, and it is not part of `sandboxPlugins`, so no Input
 * Recording, headless Level test or visual baseline sees it.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/engine";
import { createGoalPrompt } from "./goal_prompt.ts";
import { pauseScreen } from "./pause_screen.ts";
import { coinStress, registerSandboxCommands, SandboxCoinStress } from "./sandbox_commands.ts";
import { mountSandboxHud } from "./sandbox_hud.ts";

/**
 * Creates Plugin "sandboxUi" (one instance per Game: the goal prompt and the HUD keep per-Game
 * state). The HUD mounts in `load`, which runs after the ui Plugin's `load` has added the String
 * Tables, so its first text is already translated.
 */
export function createSandboxUiPlugin(): Plugin {
  const goalPrompt = createGoalPrompt();
  let unmountHud: (() => void) | null = null;
  let disposed = false;
  return definePlugin({
    name: "sandboxUi",
    doc: "Sandbox HUD, pause Screen, Controls Screen, goal prompt and the coinStress command.",
    resources: [SandboxCoinStress],
    systems: {
      coinStress,
      goalPrompt: goalPrompt.system,
    },
    setup(world) {
      const ui = world.resource("ui");
      disposed = false;
      const stopPause = ui.screens.openOn("pause", pauseScreen);
      const unregister = registerSandboxCommands(
        world.resource("consoleCommands"),
        world.resource("sandboxCoinStress"),
      );
      return () => {
        unregister();
        stopPause();
        unmountHud?.();
        unmountHud = null;
        goalPrompt.dispose();
        disposed = true;
      };
    },
    load(world) {
      if (!disposed) unmountHud = mountSandboxHud(world.resource("ui"));
      return Promise.resolve();
    },
  });
}
