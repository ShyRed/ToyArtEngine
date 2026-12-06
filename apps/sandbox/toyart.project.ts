/**
 * The sandbox Project Definition (M04 §11.1): the sandbox's content folder (`content/`), Plugins,
 * Level Scripts and input Actions in one object. Since M05 (§16.6) it also lists the sandbox
 * String Tables (`content/strings/`), which the ui Plugin loads before the first Frame. Since M09
 * (§16.1) it replicates the sample Component `toyBadge` and keeps the sandbox's own `respawn` off
 * Remote Copies (each client respawns only its own Player Character). Since M20 (§13.1) it allows up
 * to four Local Players; joins start closed and Plugin "sandboxCoopYard" opens them only in the
 * co-op yard (`?level=coopYard`), so every other sandbox Level reads devices exactly as before.
 *
 * @module
 */

import { defineProject } from "@toyart/engine";
import { sandboxInputOptions } from "./src/sandbox_input.ts";
import { sandboxLevelScripts, sandboxPlugins } from "./src/sandbox_plugins.ts";
import { SANDBOX_STRINGS } from "./src/ui/sandbox_strings.ts";

/** The sandbox Project Definition: shared by the page, headless tests, assets:import, schemas and catalog. */
export const sandboxProject = defineProject({
  name: "sandbox",
  projectUrl: import.meta.url,
  plugins: sandboxPlugins,
  levelScripts: sandboxLevelScripts,
  input: sandboxInputOptions,
  ui: { strings: SANDBOX_STRINGS, defaultLocale: "en" },
  multiplayer: { replicate: ["toyBadge", "netPatrol"], remoteStrip: ["respawn"] },
  localPlayers: { max: 4, joining: false },
});
