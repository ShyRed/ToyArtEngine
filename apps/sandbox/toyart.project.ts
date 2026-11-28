/**
 * The sandbox Project Definition (M04 §11.1): the sandbox's content folder (`content/`), Plugins,
 * Level Scripts and input Actions in one object.
 *
 * @module
 */

import { defineProject } from "@toyart/engine";
import { sandboxInputOptions } from "./src/sandbox_input.ts";
import { sandboxLevelScripts, sandboxPlugins } from "./src/sandbox_plugins.ts";

/** The sandbox Project Definition: shared by the page, headless tests, assets:import, schemas and catalog. */
export const sandboxProject = defineProject({
  name: "sandbox",
  projectUrl: import.meta.url,
  plugins: sandboxPlugins,
  levelScripts: sandboxLevelScripts,
  input: sandboxInputOptions,
});
