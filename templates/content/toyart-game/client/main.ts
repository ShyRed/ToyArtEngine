/**
 * ToyGame client entry point: creates the Game on `#game` from the Project Definition and starts
 * it. The engine comes from `@toyart/engine` (`./.toyart/engine/`, see `deno.json`), which the
 * ToyArtEngine.Client package copies there on `dotnet build`.
 *
 * Controls: WASD / arrows / left stick move, E grabs or puts down a toy box, Q throws it, R drops a
 * marble (in a Room), Escape / Start pauses. F3 toggles the debug overlay in dev builds.
 *
 * @module
 */

import { createGame, isToyArtError } from "@toyart/engine";
import { gameProject } from "./toyart.project.ts";
import { gameUiPlugin } from "./src/ui/game_ui_plugin.ts";
import { connectOnline } from "./src/online.ts";

// `?level=level.yard` starts another Level of content/levels/ (default: the Project's start Level).
const level = new URLSearchParams(location.search).get("level") ?? undefined;
const game = createGame({
  container: "#game",
  project: gameProject, // the Plugin, Level Scripts, content folder, first Level and strings
  level,
  // The HUD and the pause Screen create HTML, so the page adds them (not the Project Definition).
  plugins: [gameUiPlugin],
  // F1 opens the in-game editor in dev builds (the default `editor: "dev"`); to ship it, pass
  // `editor: "ship"` here and `toyartVite({ editor: true })` in vite.config.ts.
});
// The Systems reach the Room (game.room) and the Game Actions (game.actions) through this link.
connectOnline(game);

try {
  await game.start();
} catch (error) {
  game.log.error(
    isToyArtError(error)
      ? error
      : `The Game failed to start: ${error instanceof Error ? error.message : String(error)}`,
  );
}
