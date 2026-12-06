/**
 * The Project Definition: the Game's Content Folder (`content/`), its Plugin, Level Scripts, first
 * Level and String Tables in one object. The page (`main.ts`), headless tests and the content tools
 * all read it, so they never disagree about Components, Level Scripts or texts.
 *
 * @module
 */

import { defineProject } from "@toyart/engine";
import { countMarbles } from "./src/marbles.ts";
import { gameInputOptions } from "./src/game_input.ts";
import { gamePlugin } from "./src/game_plugin.ts";

/** The Game's Project Definition. */
export const gameProject = defineProject({
  // The Project id; the server's ToyArt:Project:Id in Server/appsettings.json is the same.
  name: "toygame",
  projectUrl: import.meta.url,
  plugins: [gamePlugin],
  // Level documents name their script: content/levels/playroom.level.json says "script": "playroom".
  levelScripts: { playroom: countMarbles },
  // E grabs a toy box (the engine's `interact`), Q throws it, R drops a marble in a Room.
  input: gameInputOptions,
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
  // In a Room the server places the Player at the Level's spawn point (or its saved position),
  // owns the marbles and the inventory (Rule Handlers in Server/Rules/) and hands the toy boxes and
  // the car (`networked` in their Prefabs) to the Players who simulate them.
  multiplayer: { mode: "auto", join: "quick", replicate: [], remoteStrip: [] },
  // Local co-op: uncomment to let a second Player drop in with a face button on a free gamepad.
  // One Group Camera keeps both in view; see docs/local-coop.md in the ToyArtEngine repository.
  // localPlayers: { max: 2 },
});
