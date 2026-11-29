/**
 * The demo Project Definition (M04 §11.1, §14.7; M05 §16.7): the demo's content folder
 * (`content/`), its Plugin, Level Scripts, first Level, String Tables and Glyph Set in one object.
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
});
