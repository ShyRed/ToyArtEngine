/**
 * The demo Project Definition (M04 §11.1, §14.7; M05 §16.7): the demo's content folder
 * (`content/`), its Plugin, Level Scripts, first Level, String Tables and Glyph Set in one object.
 * Since M09 (§16.1) it names the Player Character's Prefab for Remote Copies. Since M20 (§13.3) a
 * second Local Player can drop in with a face button on a free gamepad (`localPlayers: { max: 2 }`).
 *
 * @module
 */

import { defineProject } from "@toyart/engine";
import { demoPlugin } from "./src/demo_plugin.ts";
import { demoLevelScripts } from "./src/levels/level_scripts.ts";

/** The demo Project Definition: shared by the page, headless tests, assets:import, schemas and catalog. */
export const demoProject = defineProject({
  name: "demo",
  projectUrl: import.meta.url,
  plugins: [demoPlugin],
  levelScripts: demoLevelScripts,
  startLevel: "level.tabletop",
  ui: {
    // One String Table per language (content/strings/); English is the fallback for missing keys.
    strings: ["data.strings-en", "data.strings-de"],
    defaultLocale: "en",
    // The demo's own felt Glyphs (content/glyphs/felt.glyphs.json) over the engine defaults.
    glyphs: "data.glyphs-felt",
  },
  multiplayer: {
    // Remote Copies of other Players are spawned from the same Prefab as the local one.
    playerPrefab: "prefab.windup-player",
    // Local-only parts of that Prefab: each client respawns its own Player Character, and only
    // the local one drives the Style Zones (playerInput, the Character Controller and
    // atSpawnPoint are stripped by default).
    remoteStrip: ["fallRespawn", "styleAnchor"],
  },
  // Local co-op: a second Player joins with a face button on a free gamepad (docs/local-coop.md).
  // Its Character is spawned from multiplayer.playerPrefab beside Player 1.
  localPlayers: { max: 2 },
});
