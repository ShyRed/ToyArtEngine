/**
 * Examples app entry point (M16 contract §21): one small runnable example per Gameplay Kit feature.
 *
 * - Without `?example=`, the page shows the list of examples (Screen `examples.list`); choosing one
 *   reloads the page with `?example=<name>`.
 * - `?example=<name>` runs that example: the examples Project (content folder and the whole kit),
 *   the example's code Level and Plugins, then its `setup` (`src/examples/<name>.ts`).
 * - Engine options work as everywhere: `?renderer=webgl2|webgpu`, `?quality=`, `?seed=`,
 *   `?debug=`, `?automation=1` (in builds made with `VITE_TOYART_AUTOMATION=true`).
 *
 * Start it with `deno task dev:examples` (http://localhost:5175). Every example also runs headless
 * in its `<name>_test.ts`.
 *
 * @module
 */

import { createGame, isToyArtError } from "@toyart/engine";
import { examplesProject } from "./toyart.project.ts";
import { exampleNamed } from "./src/examples_list.ts";
import { examplesScreen, listLevel } from "./src/examples_screen.ts";

const params = new URLSearchParams(location.search);
const requested = params.get("example");
const example = requested === null ? undefined : exampleNamed(requested);

/** Reloads the page with `?example=<name>`, keeping the other URL options. */
function openExample(name: string): void {
  const next = new URLSearchParams(location.search);
  next.set("example", name);
  location.search = next.toString();
}

const game = createGame({
  container: "#game",
  project: examplesProject,
  level: example?.level ?? listLevel,
  plugins: example?.plugins ?? [],
});

try {
  if (requested !== null && example === undefined) {
    game.log.warn(`Unknown example "${requested}": showing the list.`);
  }
  if (example === undefined) game.ui.screens.push(examplesScreen(openExample));
  await game.start();
  await example?.setup?.(game);
} catch (error) {
  game.log.error(
    isToyArtError(error)
      ? error
      : `The example failed to start: ${error instanceof Error ? error.message : String(error)}`,
  );
}
