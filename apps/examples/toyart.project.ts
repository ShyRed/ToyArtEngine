/**
 * The examples Project Definition (M16 contract §21): the content folder (`content/`: String
 * Tables, one dialogue, one World Transformation, the Prefabs the Spawner and Build Mode examples
 * use, and the decal texture) and the whole Gameplay Kit. Every example runs on top of it with its
 * own code Level and Plugins (`src/examples/<name>.ts`).
 *
 * The kit is a Project Plugin (not a per-example one) because the content documents use kit
 * Components, and `deno task assets:import` validates them against the Project's Components.
 *
 * @module
 */

import { defineProject } from "@toyart/engine";
import { createKitPlugin } from "@toyart/engine/kit";

/** The examples Project Definition: shared by the page, the headless tests and assets:import. */
export const examplesProject = defineProject({
  name: "examples",
  projectUrl: import.meta.url,
  plugins: [createKitPlugin()],
  ui: { strings: ["data.strings-en"], defaultLocale: "en" },
  // Every example runs offline: the kit applies its rules locally (docs/gameplay-kit.md).
  multiplayer: { mode: "off" },
});
