/**
 * The Gameplay Kit Plugin (M16 contract §3.1, ADR 0103): `createKitPlugin(options)` installs every
 * kit feature (or the `features` subset plus their dependencies) as one Plugin per feature, plus the
 * always-present `kitFlags` and `kitItems` Plugins; `kitPlugins.<feature>(options)` builds one
 * feature's Plugin alone for Games that assemble their own set (add its dependencies yourself:
 * enemies needs combat, npc needs nav).
 *
 * Plugin names are camelCase (the registry's name rule): "kit" and "kit<Feature>" (`kitCombat`), so
 * System names are `kitCombat.<name>`.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { createBuildingPlugin } from "./building/building_plugin.ts";
import { createCheckpointsPlugin } from "./checkpoints/checkpoints_plugin.ts";
import { createCombatPlugin } from "./combat/combat_plugin.ts";
import { createDecalsPlugin } from "./decals/decals_plugin.ts";
import { createDialoguePlugin } from "./dialogue/dialogue_plugin.ts";
import { createEnemiesPlugin } from "./enemies/enemies_plugin.ts";
import { createFlagsPlugin } from "./flags/flags_plugin.ts";
import { createInteractionPlugin } from "./interaction/interaction_plugin.ts";
import { createItemsPlugin } from "./items/items_plugin.ts";
import {
  type KitFeature,
  type KitOptions,
  type ResolvedKitOptions,
  resolveKitOptions,
} from "./kit_options.ts";
import { createNavPlugin } from "./nav/nav_plugin.ts";
import { createNpcPlugin } from "./npc/npc_plugin.ts";
import { createPickupsPlugin } from "./pickups/pickups_plugin.ts";
import { createSignalsPlugin } from "./signals/signals_plugin.ts";
import { createSpawnersPlugin } from "./spawners/spawners_plugin.ts";
import { createTransformationsPlugin } from "./transformations/transformations_plugin.ts";

/** The factory of each feature's Plugin, from resolved options. */
const FEATURE_FACTORIES: Readonly<Record<KitFeature, (options: ResolvedKitOptions) => Plugin>> = {
  interaction: createInteractionPlugin,
  pickups: createPickupsPlugin,
  checkpoints: createCheckpointsPlugin,
  signals: createSignalsPlugin,
  combat: createCombatPlugin,
  npc: createNpcPlugin,
  nav: createNavPlugin,
  spawners: createSpawnersPlugin,
  enemies: createEnemiesPlugin,
  dialogue: createDialoguePlugin,
  building: createBuildingPlugin,
  transformations: createTransformationsPlugin,
  decals: createDecalsPlugin,
};

const KIT_PLUGIN_DOC =
  "The Gameplay Kit: interactables, collectibles, checkpoints, Signals, health, NPCs, pathfinding, Spawners, enemies, dialogue, Build Mode, World Transformation Events and decals.";

/**
 * Plugin "kit": every kit feature (or `options.features` plus their dependencies), each as its own
 * Plugin, plus the flags and items Plugins. Throws TAE9031 for an invalid option.
 *
 * @example
 * ```ts
 * export default defineProject({ plugins: [createKitPlugin({ features: ["pickups", "checkpoints"] })] });
 * ```
 */
export function createKitPlugin(options?: KitOptions): Plugin {
  const resolved = resolveKitOptions(options);
  return definePlugin({
    name: "kit",
    doc: KIT_PLUGIN_DOC,
    plugins: [
      createFlagsPlugin(),
      createItemsPlugin(),
      ...resolved.features.map((feature) => FEATURE_FACTORIES[feature](resolved)),
    ],
  });
}

/** One feature's Plugin alone (names "kit<Feature>"); dependencies are not added. TAE9031 for bad options. */
export const kitPlugins: Readonly<Record<KitFeature, (options?: KitOptions) => Plugin>> = Object
  .freeze(
    Object.fromEntries(
      (Object.keys(FEATURE_FACTORIES) as KitFeature[]).map((feature) => [
        feature,
        (options?: KitOptions) => FEATURE_FACTORIES[feature](resolveKitOptions(options)),
      ]),
    ) as Record<KitFeature, (options?: KitOptions) => Plugin>,
  );

/** Component names a Game adds to `multiplayer.replicate` so kit state reaches Remote Copies. */
export const KIT_REPLICATED_COMPONENTS: readonly ["health", "signalSwitch", "npcBrain"] = Object
  .freeze(["health", "signalSwitch", "npcBrain"] as const);
