/**
 * ToyGame client entry point: creates the Game on `#game` from the Project Definition and starts
 * it. The engine comes from `@toyart/engine` (`./.toyart/engine/`, see `deno.json`), which the
 * ToyArtEngine.Client package copies there on `dotnet build`.
 *
 * Controls: WASD / arrows / left stick move, Escape / Start pauses. F3 toggles the debug overlay
 * in dev builds.
 *
 * @module
 */

import { createGame, isToyArtError } from "@toyart/engine";
import { gameProject } from "./toyart.project.ts";
import { gameUiPlugin } from "./src/ui/game_ui_plugin.ts";

const game = createGame({
  container: "#game",
  project: gameProject, // the Plugin, Level Scripts, content folder, first Level and strings
  // The HUD and the pause Screen create HTML, so the page adds them (not the Project Definition).
  plugins: [gameUiPlugin],
});

try {
  await game.start();
} catch (error) {
  game.log.error(
    isToyArtError(error)
      ? error
      : `The Game failed to start: ${error instanceof Error ? error.message : String(error)}`,
  );
}
