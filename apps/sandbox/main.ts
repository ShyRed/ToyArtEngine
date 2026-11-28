/**
 * Sandbox entry point: the M01 "hello" Level (a toy driven around a Diorama board, §12.4 of the M01
 * contract) and the M02 physics Levels (§11.1 of the M02 contract).
 *
 * Sandbox URL parameters:
 *
 * - `?level=` picks the start Level: `hello` (default), `platformerCourse`, `topdownYard`,
 *   `thirdpersonPark`. Digit1..Digit4 switch Levels while playing.
 * - `?paused=1` pauses the clock before `start()`, so no Tick runs until a test steps (used by
 *   `e2e/platformer.e2e.ts`).
 *
 * Controls: WASD / arrows / left stick / touch stick move, Space / South / A jumps, Shift / R1
 * dashes (top-down yard), the mouse or right stick looks around (park), F3 toggles the debug overlay
 * and F4 the physics debug view, `?renderer=webgl2` forces WebGL2.
 *
 * Console access exists only where the engine installs `window.__toyart`: in dev builds (unless
 * `?debug=0`), and with `?automation=1` in builds made with `VITE_TOYART_AUTOMATION=true` (the e2e
 * build). There the console has `__toyart.pause()`, `__toyart.step(1)`, `__toyart.resume()` and
 * `game.time.setScale(0.5)`. A plain production build exposes neither (owner decision, M01 §8.5).
 *
 * @module
 */

import { createGame, isToyArtError } from "@toyart/engine";
import { sandboxLevels } from "./src/levels/levels_by_name.ts";
import { sandboxInputOptions } from "./src/sandbox_input.ts";
import { sandboxPlugins } from "./src/sandbox_plugins.ts";

const params = new URLSearchParams(location.search);
const levelName = params.get("level") ?? "hello";
const level = sandboxLevels[levelName];
if (level === undefined) {
  console.warn(
    `Unknown ?level=${levelName}; known Levels: ${Object.keys(sandboxLevels).join(", ")}. ` +
      `Loading "hello".`,
  );
}

const game = createGame({
  container: "#game",
  perspective: "topDown",
  style: "diorama",
  plugins: sandboxPlugins,
  input: sandboxInputOptions,
  level: level ?? sandboxLevels.hello,
});
if (params.get("paused") === "1") game.time.pause();

try {
  await game.start();
  // Sandbox only: the whole Game for the console (and the e2e tests), gated like window.__toyart.
  const view = globalThis as unknown as Window;
  if (view.__toyart === game.automation) Object.assign(globalThis, { game });
} catch (error) {
  // Log the cause as readable text (TAE2001 names the backends it tried) instead of leaving an
  // unhandled rejection.
  game.log.error(
    isToyArtError(error)
      ? error
      : `The sandbox failed to start: ${error instanceof Error ? error.message : String(error)}`,
  );
}
