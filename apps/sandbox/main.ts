/**
 * Sandbox entry point: the M01 "hello" Level, a toy driven around a Diorama board (§12.4 of the M01
 * contract).
 *
 * Controls: WASD / arrows / left stick / touch stick drive the toy, Space / South / A hops, F3 toggles
 * the debug overlay, `?renderer=webgl2` forces WebGL2.
 *
 * Console access exists only where the engine installs `window.__toyart`: in dev builds (unless
 * `?debug=0`), and with `?automation=1` in builds made with `VITE_TOYART_AUTOMATION=true` (the e2e
 * build). There the console has `__toyart.pause()`, `__toyart.step(1)`, `__toyart.resume()` and
 * `game.time.setScale(0.5)`. A plain production build exposes neither (owner decision, §8.5).
 *
 * @module
 */

import { createGame, isToyArtError } from "@toyart/engine";
import { hello } from "./src/hello_plugin.ts";
import { helloLevel } from "./src/hello_level.ts";

const game = createGame({
  container: "#game",
  perspective: "topDown",
  style: "diorama",
  plugins: [hello],
  level: helloLevel,
});

try {
  await game.start();
  // Sandbox only: the whole Game for the console (and the e2e test), gated like window.__toyart.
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
