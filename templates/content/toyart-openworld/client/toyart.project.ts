/**
 * The Project Definition: the Game's Content Folder (`content/`), its Plugins, first Level and
 * String Tables in one object. The page (`main.ts`), headless tests and the content tools all read
 * it, so they never disagree about Components or texts.
 *
 * @module
 */

import { defineProject } from "@toyart/engine";
import { createKitPlugin } from "@toyart/engine/kit";
import { gameInputOptions } from "./src/game_input.ts";
import { gamePlugin } from "./src/game_plugin.ts";

/** The Game's Project Definition. */
export const gameProject = defineProject({
  // The Project id; the server's ToyArt:Project:Id in Server/appsettings.json is the same.
  name: "toygame",
  projectUrl: import.meta.url,
  plugins: [
    // The Gameplay Kit features this Game uses: the bell's prompt (interaction), wood (pickups,
    // checked by the server's PickUp in a Room), Build Mode and the spring transformation.
    createKitPlugin({ features: ["interaction", "pickups", "building", "transformations"] }),
    gamePlugin,
  ],
  // E rings the bell (the engine's `interact`), B enters and leaves Build Mode.
  input: gameInputOptions,
  // An Open World Level: the Game server generates the meadow Chunk by Chunk around every Player.
  startLevel: "level.meadow",
  ui: {
    // One String Table per language in content/strings/; English is the fallback for missing keys.
    strings: ["data.strings-en"],
    defaultLocale: "en",
  },
  // Multiplayer: once the Game server answers, the page signs in (a guest unless an Account is
  // signed in), connects to /ws and joins the meadow's one Open World Room, shared by up to 64
  // Players. The server owns the wood and the bell (`networked` in their Prefabs), the inventory,
  // every build and the spring Flag (Rule Handlers in Server/Rules/). Offline (no Game server) only
  // the home Chunk exists: the camp without the generated land around it.
  multiplayer: { mode: "auto", join: "quick", replicate: [], remoteStrip: [] },
});
