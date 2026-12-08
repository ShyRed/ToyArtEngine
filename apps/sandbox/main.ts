/**
 * Sandbox entry point: the M01 "hello" Level (a toy driven around a Diorama board, §12.4 of the M01
 * contract), the M02 physics Levels (§11.1 of the M02 contract), the M03 reference Levels and
 * split view (§13.1–§13.2 of the M03 contract) and the M04 assets demo (§14.6 of the M04 contract),
 * the first sandbox Level that is a Level document (`content/levels/assets-demo.level.json`).
 *
 * Sandbox URL parameters:
 *
 * - `?level=` picks the start Level: `hello` (default), `platformerCourse`, `topdownYard`,
 *   `thirdpersonPark`, `referenceDiorama`, `referenceStorybook`, `platformerStorybook`,
 *   `assetsDemo` (loaded by Asset ID from `content/`), `openWorld`, `soundGarden` (the M14 sound
 *   garden: impacts, ambience, cave reverb, a music box and captions; KeyB drops its pedestal toys
 *   again), `musicBox` (the M15 music box: meadow, village and shop Music Zones and a music panel
 *   that KeyM toggles), `coopYard` (the M20 co-op yard: a Group Camera for up to four Local
 *   Players, who join with a face button on a free gamepad, and a panel with join and leave
 *   buttons, the framing numbers and a push / catchUp switch), or any `level.*` Asset ID.
 *   Digit1..Digit8 switch Levels while playing.
 * - `?view=split` shows the Style System demo instead: `referenceDiorama` three times, in Diorama,
 *   Storybook and a Preset Blend driven by a slider and an "Animate 2 s" button.
 * - `?ui=0` leaves out the sandbox UI Plugin (HUD, pause Screen, goal prompt; M05 §16.6), which
 *   screenshot-based e2e tests pass; the split view never has it.
 * - `?paused=1` pauses the clock before `start()`, so no Tick runs until a test steps (used by
 *   the e2e tests).
 * - Engine options: `?renderer=webgl2|webgpu`, `?quality=low|medium|high|auto`,
 *   `?style=diorama|storybook|diorama:0.7,storybook:0.3`, `?seed=`, `?debug=`, `?automation=`.
 *
 * Controls: WASD / arrows / left stick / touch stick move, Space / South / A jumps, Shift / R1
 * dashes (top-down yard), the mouse or right stick looks around (park), Escape / Start opens the
 * pause Screen (Resume, Controls, Language, UI Theme, Restart Level), F3 toggles the debug overlay
 * and F4 the physics debug view; in dev and automation builds Backquote opens the dev console and
 * F2 the Dev Tools Panel.
 *
 * Console access exists only where the engine installs `window.__toyart` (also reachable as
 * `window.toyart`): in dev builds (unless `?debug=0`), and with `?automation=1` in builds made with
 * `VITE_TOYART_AUTOMATION=true` (the e2e build). There the console has `__toyart.pause()`,
 * `__toyart.step(1)`, `__toyart.resume()`, `toyart.inspect("player")`, `toyart.dumpWorld()`,
 * `toyart.loadLevel("level.assets-demo")`, `game.time.setScale(0.5)` and
 * `openDefaultScreen("engine.menu.settings")` (the engine's default settings Screen, which the
 * sandbox menus do not lead to); `window.__loadId` changes
 * only when the page reloads (the hot reload e2e test checks it stays). A plain production build
 * exposes none of them (owner decision, M01 §8.5).
 *
 * In `deno task dev`, edits under `content/` reach the running page without a reload (hot reload of
 * Level, Prefab and Animation Graph documents and imported meshes and textures, M04 §10.9).
 *
 * @module
 */

import { createGame, isToyArtError } from "@toyart/engine";
import {
  sandboxLevelNames,
  sandboxLevels,
  sandboxLevelSource,
} from "./src/levels/levels_by_name.ts";
import { sandboxProject } from "./toyart.project.ts";

/**
 * Whether this build has `openDefaultScreen` (dev and automation builds). Literal `import.meta.env`
 * members that Vite replaces and the minifier folds, so a plain production build drops the
 * default Screens: the engine's manual chunk would otherwise take them in eagerly (check:bundle).
 */
const DEFAULT_SCREENS_IN_BUILD: boolean =
  // @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
  import.meta.env?.DEV !== false ||
  // @ts-expect-error: as above.
  import.meta.env?.VITE_TOYART_AUTOMATION === "true";

const params = new URLSearchParams(location.search);
const view = globalThis as unknown as Window;

/** The normal sandbox: one Game in #game. */
async function startSandbox(): Promise<void> {
  const levelName = params.get("level") ?? "hello";
  const level = sandboxLevelSource(levelName);
  if (level === undefined) {
    console.warn(
      `Unknown ?level=${levelName}; known Levels: ${sandboxLevelNames.join(", ")}. ` +
        `Loading "hello".`,
    );
  }
  // The sandbox HUD and menus exist on this page only, never in the split view or with ?ui=0; their
  // code loads as its own chunk, so it does not count against the eager bundle (M05 §19.5).
  const uiPlugins = params.get("ui") === "0"
    ? []
    : [(await import("./src/ui/sandbox_ui_plugin.ts")).createSandboxUiPlugin()];
  const game = createGame({
    container: "#game",
    perspective: "topDown",
    style: "diorama",
    project: sandboxProject,
    levels: sandboxLevels,
    level: level ?? sandboxLevels.hello,
    plugins: uiPlugins,
    // F1 opens the in-game editor in dev and automation builds only (M08 §3.1); plain production
    // builds contain no editor code (check:bundle).
    editor: "dev",
  });
  if (params.get("paused") === "1") game.time.pause();
  try {
    await game.start();
    // Sandbox only: the whole Game for the console (and the e2e tests), gated like window.__toyart.
    if (view.__toyart === game.automation) {
      Object.assign(globalThis, { game, __loadId: crypto.randomUUID() });
      // openDefaultScreen("engine.menu.settings" | "engine.menu.touchLayout") for the 200 % text
      // e2e: the sandbox's own pause Screen does not lead to them (src/ui/default_screens_opener.ts).
      if (DEFAULT_SCREENS_IN_BUILD) {
        const { createDefaultScreenOpener } = await import("./src/ui/default_screens_opener.ts");
        Object.assign(globalThis, { openDefaultScreen: createDefaultScreenOpener(game) });
      }
    }
  } catch (error) {
    // Log the cause as readable text (TAE2001 names the backends it tried) instead of leaving an
    // unhandled rejection.
    game.log.error(
      isToyArtError(error)
        ? error
        : `The sandbox failed to start: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** `?view=split`: three Games side by side (loaded on demand). */
async function startSplit(): Promise<void> {
  const { pageOptionsFrom, startSplitView } = await import("./src/split_view.ts");
  const games = await startSplitView(
    document.querySelector<HTMLElement>("#game")!,
    pageOptionsFrom(params),
  );
  // Sandbox only, gated like window.__toyart (which belongs to pane 3): every pane for the e2e test.
  if (view.__toyart !== undefined && view.__toyart === games[2].automation) {
    Object.assign(globalThis, { game: games[2], splitView: { games } });
  }
}

if (params.get("view") === "split") await startSplit();
else await startSandbox();
