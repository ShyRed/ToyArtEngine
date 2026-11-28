/**
 * The Plugins of every sandbox Game: `main.ts`, the recordings, the replay test and the Level tests
 * use this one list, so a recording replays against exactly the Plugins it was made with.
 *
 * @module
 */

import type { Plugin } from "@toyart/engine";
import { hello } from "./hello_plugin.ts";
import { sandboxPhysics } from "./sandbox_physics_plugin.ts";

/** Plugin "hello" (the M01 board) and Plugin "sandboxPhysics" (the physics Levels). */
export const sandboxPlugins: readonly Plugin[] = [hello, sandboxPhysics];
