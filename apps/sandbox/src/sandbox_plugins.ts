/**
 * The Plugins of every sandbox Game: `main.ts`, the split view, the recordings, the replay test and
 * the Level tests use this one list, so a recording replays against exactly the Plugins it was made
 * with.
 *
 * @module
 */

import type { LevelScript, Plugin } from "@toyart/engine";
import { hello } from "./hello_plugin.ts";
import { assetsDemoScript } from "./levels/assets_demo_script.ts";
import { sandboxReference } from "./levels/reference/reference_plugin.ts";
import { sandboxCoopYard } from "./levels/coop_yard.ts";
import { sandboxMusicBox } from "./levels/music_box.ts";
import { sandboxSoundGarden } from "./levels/sound_garden.ts";
import { sandboxPhysics } from "./sandbox_physics_plugin.ts";
import { sandboxMultiplayer } from "./multiplayer.ts";

/**
 * Plugin "hello" (the M01 board), "sandboxReference" (Reference Level helpers), "sandboxPhysics"
 * (the physics Levels), "sandboxMultiplayer" (the replicated sample Component `toyBadge`, M09) and
 * "sandboxSoundGarden" (the sound garden's drop key, M14), "sandboxMusicBox" (the stems score and
 * the music box panel, M15) and "sandboxCoopYard" (joins, panel and Keep-in-Frame switch of the
 * co-op yard, M20).
 */
export const sandboxPlugins: readonly Plugin[] = [
  hello,
  sandboxReference,
  sandboxPhysics,
  sandboxMultiplayer,
  sandboxSoundGarden,
  sandboxMusicBox,
  sandboxCoopYard,
];

/**
 * The sandbox Level Scripts (M04 §6.4), registered through the sandbox Project Definition: Level
 * documents name them in `script` (`level.assets-demo` runs "assetsDemo").
 */
export const sandboxLevelScripts: Readonly<Record<string, LevelScript>> = {
  assetsDemo: assetsDemoScript,
};
