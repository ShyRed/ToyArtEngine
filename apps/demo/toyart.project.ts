/**
 * The demo Project Definition (M04 §11.1, §14.7): the demo's content folder (`content/`), its
 * Plugin, Level Scripts and first Level in one object.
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
});
