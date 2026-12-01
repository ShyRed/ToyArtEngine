/**
 * The Project Definition: the Game's Content Folder (`content/`), its Plugin, Level Scripts, first
 * Level and String Tables in one object. The page (`main.ts`), headless tests and the content tools
 * all read it, so they never disagree about Components, Level Scripts or texts.
 *
 * @module
 */

import { defineProject } from "@toyart/engine";
import { countMarbles } from "./src/marbles.ts";
import { gamePlugin } from "./src/game_plugin.ts";

/** The Game's Project Definition. */
export const gameProject = defineProject({
  // The Project id; the server's ToyArt:Project:Id in Server/appsettings.json is the same.
  name: "toygame",
  projectUrl: import.meta.url,
  plugins: [gamePlugin],
  // Level documents name their script: content/levels/playroom.level.json says "script": "playroom".
  levelScripts: { playroom: countMarbles },
  startLevel: "level.playroom",
  ui: {
    // One String Table per language in content/strings/; English is the fallback for missing keys.
    strings: ["data.strings-en"],
    defaultLocale: "en",
  },
  // Multiplayer: once the Game server answers, the page signs in (a guest unless an Account is
  // signed in), connects to /ws and quick joins a Room of the current Level, or the Room of
  // `#join=CODE`. Other Players appear as Remote Copies of your Player Character. List your own
  // replicated Components in `replicate`, local-only ones in `remoteStrip`; mode "off" plays alone.
  multiplayer: { mode: "auto", join: "quick", replicate: [], remoteStrip: [] },
});
