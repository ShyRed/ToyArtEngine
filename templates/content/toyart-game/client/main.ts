/**
 * ToyGame client entry point: creates the Game on `#game` from the Project Definition and starts
 * it. The engine comes from `@toyart/engine` (`./.toyart/engine/`, see `deno.json`), which the
 * ToyArtEngine.Client package copies there on `dotnet build`.
 *
 * Every Game made from a ToyArtEngine template shares this page; the Game's own Plugin, Levels and
 * controls come from `toyart.project.ts` and `src/`, and the Game's `README.md` lists its controls.
 * Dev builds add the developer tools: F1 opens the in-game editor; F2 (Dev Tools), F3 (profiler)
 * and Shift+F2 (Network) toggle panels in the Tool Dock on the right, which starts closed.
 *
 * @module
 */

import { createGame, isToyArtError } from "@toyart/engine";
import { gameProject } from "./toyart.project.ts";
import { gameUiPlugin } from "./src/ui/game_ui_plugin.ts";
import { connectOnline } from "./src/online.ts";

// `?level=level.<name>` starts content/levels/<name>.level.json (default: the Project's start Level).
const level = new URLSearchParams(location.search).get("level") ?? undefined;
const game = createGame({
  container: "#game",
  project: gameProject, // the Plugin, Level Scripts, content folder, first Level and strings
  level,
  // The HUD creates HTML, so the page adds it (not the Project Definition).
  plugins: [gameUiPlugin],
  // F1 opens the in-game editor in dev builds (the default `editor: "dev"`); to ship it, pass
  // `editor: "ship"` here and `toyartVite({ editor: true })` in vite.config.ts.
});
// The Systems reach the Room (game.room) and the Game Actions (game.actions) through this link;
// `src/online.ts` also installs the Game's menus there (title, pause, settings) when it has any.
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
