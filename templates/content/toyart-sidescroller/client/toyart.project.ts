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

/** The Game's Project Definition. */
export const gameProject = defineProject({
  // The Project id; the server's ToyArt:Project:Id in Server/appsettings.json is the same.
  name: "toygame",
  projectUrl: import.meta.url,
  plugins: [
    // The gameplay kit features this Game uses (docs: gameplay-kit.md in the engine repository):
    // coins, checkpoints and respawn, health and damage, patrolling enemies, the ladybug nest.
    createKitPlugin({ features: ["pickups", "checkpoints", "combat", "enemies", "spawners"] }),
    gamePlugin,
  ],
  // The engine's default input: A/D or the left stick run, Space or gamepad South jumps,
  // Escape or Start pauses.
  startLevel: "level.meadow-1",
  ui: {
    // One String Table per language in content/strings/; English is the fallback for missing keys.
    strings: ["data.strings-en"],
    defaultLocale: "en",
  },
  // Multiplayer: once the Game server answers, the page signs in (a guest unless an Account is
  // signed in), connects to /ws and quick joins a Room of the current Level, or the Room of
  // `#join=CODE`. The server owns the coins (the built-in PickUp checks the reach and fills the
  // inventory) and hands each ladybug to one Player who simulates it (`networked` delegated in
  // prefab.ladybug); defeats go through the built-in Defeat. `health` replicates, so everyone sees
  // the same hearts and defeated ladybugs.
  multiplayer: { mode: "auto", join: "quick", replicate: ["health"], remoteStrip: [] },
  // Local co-op: uncomment to let a second Player drop in with a face button on a free gamepad.
  // One Group Camera keeps both in view; see docs/local-coop.md in the ToyArtEngine repository.
  // localPlayers: { max: 2 },
});
