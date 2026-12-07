/**
 * The kit Plugin (M16 contract §3.1): feature Plugins and their names, dependency resolution,
 * option checks (TAE9031) and registration in a headless Game.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createGame } from "../create_game.ts";
import { createKitPlugin, KIT_REPLICATED_COMPONENTS, kitPlugins } from "./kit_plugin.ts";
import { KIT_FEATURES, resolveKitOptions } from "./kit_options.ts";

function featureNames(plugin: ReturnType<typeof createKitPlugin>): string[] {
  return plugin.plugins.map((dependency) => dependency.name);
}

Deno.test("createKitPlugin installs flags, items and every feature by default", () => {
  const plugin = createKitPlugin();
  assertEquals(plugin.name, "kit");
  assertEquals(featureNames(plugin), [
    "kitFlags",
    "kitItems",
    ...KIT_FEATURES.map((feature) => `kit${feature[0].toUpperCase()}${feature.slice(1)}`),
  ]);
});

Deno.test("features narrow the kit and add dependencies (enemies → combat, npc → nav)", () => {
  assertEquals(featureNames(createKitPlugin({ features: ["enemies"] })), [
    "kitFlags",
    "kitItems",
    "kitCombat",
    "kitEnemies",
  ]);
  assertEquals(resolveKitOptions({ features: ["npc", "pickups"] }).features, [
    "pickups",
    "npc",
    "nav",
  ]);
});

Deno.test("invalid kit options fail with TAE9031", () => {
  const cases: Parameters<typeof createKitPlugin>[0][] = [
    // deno-lint-ignore no-explicit-any
    { features: ["jetpack" as any] },
    { hitStopMs: -1 },
    { respawn: { holdS: Number.NaN } },
    { interaction: { maxPrompts: 5 } },
  ];
  for (const options of cases) {
    const error = assertThrows(() => createKitPlugin(options));
    assert(isToyArtError(error, "TAE9031"), String(error));
  }
});

Deno.test("kitPlugins builds one feature alone; flags and items are shared objects", () => {
  assertEquals(kitPlugins.npc().name, "kitNpc");
  assertEquals(kitPlugins.decals().name, "kitDecals");
  const a = createKitPlugin();
  const b = createKitPlugin({ features: ["dialogue"] });
  assert(a.plugins[0] === b.plugins[0], "one kitFlags Plugin object");
  assertEquals(KIT_REPLICATED_COMPONENTS, ["health", "signalSwitch", "npcBrain"]);
});

Deno.test("the kit registers its Components and events in a headless Game", () => {
  const game = createGame({ headless: true, plugins: [createKitPlugin()] });
  try {
    for (const name of ["interactable", "collectible", "health", "spawner", "npcBrain", "patrol"]) {
      assert(game.registry.component(name) !== undefined, name);
    }
    const events = new Set(game.registry.events().map((event) => event.name));
    for (const name of ["interacted", "itemCollected", "damaged", "flagChanged", "spawned"]) {
      assert(events.has(name), name);
    }
    assertEquals(game.world.resource("gameLink").game, game);
  } finally {
    game.stop();
  }
});
