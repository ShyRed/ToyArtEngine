/**
 * The Project Definition: the Game's Content Folder (`content/`), its Plugins, first Level and
 * String Tables in one object. The page (`main.ts`), headless tests and the content tools all read
 * it, so they never disagree about Components or texts.
 *
 * @module
 */

import { defineProject } from "@toyart/engine";
import { createKitPlugin } from "@toyart/engine/kit";
import { gamePlugin } from "./src/game_plugin.ts";

/** The Gameplay Kit features the garden uses (`npc` brings `nav`, the paths over Walkable Data). */
export const kitPlugin = createKitPlugin({
  features: ["interaction", "pickups", "signals", "npc", "dialogue"],
});

/** The Game's Project Definition. */
export const gameProject = defineProject({
  // The Project id; the server's ToyArt:Project:Id in Server/appsettings.json is the same.
  name: "toygame",
  projectUrl: import.meta.url,
  plugins: [kitPlugin, gamePlugin],
  // content/levels/garden.level.json: a generated garden (Level Recipe garden.maze) with the
  // gardener, the key, the flowers and the gate.
  startLevel: "level.garden",
  ui: {
    // One String Table per language in content/strings/; English is the fallback for missing keys.
    strings: ["data.strings-en"],
    defaultLocale: "en",
  },
  // Multiplayer: once the Game server answers, the page signs in (a guest unless an Account is
  // signed in), connects to /ws and quick joins a Room of the current Level, or the Room of
  // `#join=CODE`. The server generates the garden, owns the key, the flowers and the Flags, and
  // hands the gardener (`networked`, simulation "delegated") to one Player, whose client walks
  // him; `npcBrain` is replicated so the others see his state. Mode "off" plays alone.
  multiplayer: { mode: "auto", join: "quick", replicate: ["npcBrain"], remoteStrip: [] },
  // Local co-op: uncomment to let a second Player drop in with a face button on a free gamepad.
  // One Group Camera keeps both in view; see docs/local-coop.md in the ToyArtEngine repository.
  // localPlayers: { max: 2 },
});
