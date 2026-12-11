/**
 * Demo game entry point: "Windup Playroom" (docs/demo-game.md), a wind-up toy adventure built on
 * the public `@toyart/engine` API only.
 *
 * M02 slice: the Tabletop hub (top-down, dash lanes, ramps) and Shelf 1 (platformer: book gaps,
 * sloped spines, drawers, one-way edges). Collect gears; three open the portal to the shelf.
 *
 * M03 slice: the Tabletop has the Diorama look and the shelf the Storybook look (each Level sets its
 * style), toy materials, outlines and blob shadows, squash and pickup bursts, a parallax paper
 * backdrop on Shelf 1, and Quality Presets (`?quality=low|medium|high|auto`; default `auto`: low on
 * a coarse pointer, else high, with an automatic step-down).
 *
 * M04 slice: both Levels and every piece in them are JSON documents in `content/` (Level and Prefab
 * files referenced by Asset ID), the Player is the skinned, animated wind-up toy, and wind-up mice
 * patrol both Levels. The Project Definition (`toyart.project.ts`) brings the Plugin, the Level
 * Scripts, the first Level (`level.tabletop`), and since M05 the String Tables and the Glyph Set;
 * in dev, saving a file in `content/` updates the running Game without a reload.
 *
 * M05 slice: a title Screen (Play, language), the HUD parts counter, a pause menu on Escape /
 * gamepad Start (graphics quality, language, controls, back to title), input Glyphs that follow the
 * Player's device, and English and German texts. The static splash in `index.html` covers the
 * start-up load and is removed once the Game runs.
 *
 * M20 slice: local co-op for two. A face button on a second gamepad drops Player 2 in beside Player
 * 1; one Group Camera keeps both in view (it pushes back on the Tabletop and catches a straggler up
 * on Shelf 1), each Player has a corner panel with their own parts count, a fall brings a Player
 * back beside the other, the landing rumble goes to the Player who landed, and the pause menu lets
 * Player 2 leave.
 *
 * M22 slice: the showcase. The Tabletop and Shelf 1 are rebuilt on the Look Target rules (Moods,
 * contact shadows, toy Recipes), the windowsill garden follows Shelf 1 and ends the demo with the
 * wind-up key, the Player and the mice are Toy Figures with a turning key on their backs, the title
 * Screen shows the Tabletop behind it as a live backdrop, and the HUD uses the HUD kit v2.
 *
 * M23: with `?automation=1` in an automation build, `?level=tabletop|shelfOne|windowsill` opens that
 * Level directly, without the title Screen (`src/start_level.ts`; the frame budget e2e uses it).
 *
 * Controls: WASD / arrows / left stick move, Space / South jumps (Shelf 1), Shift / R1 dashes
 * (Tabletop), Escape / Start pauses. F3 toggles the debug overlay and F4 the physics debug view in
 * dev builds.
 *
 * @module
 */

import { createGame, isToyArtError } from "@toyart/engine";
import { demoProject } from "./toyart.project.ts";
import { createDemoUiPlugin } from "./src/ui/demo_ui_plugin.ts";
import { mountPlayerParts } from "./src/ui/player_parts.ts";
import type { QualityChoice } from "./src/ui/pause_menu.ts";
import { createTitleScreen } from "./src/ui/title_screen.ts";
import { demoStart } from "./src/start_level.ts";

/**
 * Whether this build honours `?automation=1` (dev builds and `VITE_TOYART_AUTOMATION=true`
 * builds). Literal `import.meta.env` members that Vite replaces at build time.
 */
const AUTOMATION_IN_BUILD: boolean =
  // @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
  import.meta.env?.DEV !== false ||
  // @ts-expect-error: as above.
  import.meta.env?.VITE_TOYART_AUTOMATION === "true";

// M23 §3.1: `?level=` with `?automation=1` opens that Level directly (no title Screen).
const start = demoStart(location.search, AUTOMATION_IN_BUILD);
if (start.warning !== null) console.warn(start.warning);

// The title Screen draws the Tabletop behind it through the renderer (a live, slowly circling
// camera; one still Frame at low Quality). `game` is assigned before the Screen mounts.
const backdrop = {
  get renderer() {
    return game.renderer;
  },
  get frameRate() {
    return game.frameRate;
  },
  get room() {
    return game.room; // online the still Frame holds nothing, so Ticks keep draining Snapshots
  },
};
const titleScreen = createTitleScreen(backdrop);

const game = createGame({
  container: "#game",
  project: demoProject, // Plugin "demo", Level Scripts, content folder, first Level, strings, Glyphs
  perspective: "topDown",
  style: "diorama", // the first Level sets its own style too
  ...(start.level === null ? {} : { level: start.level }),
  // No `editor` option: the default policy "dev" opens the in-game editor with F1 in dev builds.
  // The HUD and the pause menu exist only on the page (they create HTML), so they are added here.
  plugins: [
    createDemoUiPlugin({
      // What the Graphics stepper shows while the Player has not picked a quality.
      currentQuality: (): QualityChoice =>
        game.renderer.autoQuality ? "auto" : game.renderer.quality,
      titleScreen, // "Back to title" opens the one with the live backdrop
    }),
  ],
});

// Pushed before start(): Ticks hold from the first Frame on, and the title appears over the loaded
// Tabletop as soon as start() resolves. A Level opened by `?level=` starts playing at once.
if (start.level === null) game.ui.screens.push(titleScreen);

try {
  await game.start();
  // Local co-op: each Player's own parts counter in their HUD panel (shown with two Players).
  mountPlayerParts(game.ui, game.localPlayers);
} catch (error) {
  game.log.error(
    isToyArtError(error)
      ? error
      : `The demo failed to start: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  document.querySelector("#splash")?.remove();
}
