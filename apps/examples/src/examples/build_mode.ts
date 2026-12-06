/**
 * Example "build-mode" (GPK-11): Build Mode with a palette of two entries, a crate Prefab
 * (`content/prefabs/crate.prefab.json`) and the shipped hedge Kit Set. A tinted ghost follows the
 * aim point 2 m in front of the Player Character, snapped to the grid (green in range, red out of
 * it); the palette strip sits in the `bottom` slot.
 *
 * Default input: `interact` places, `dash` removes the build at the aim, `menuLeft`/`menuRight`
 * pick the palette entry, `zoom` turns it. Offline Build Mode applies the change locally (nothing
 * is saved); online it calls `BuildPlace`/`BuildRemove` (Prefabs registered with `AddBuildable`)
 * or `EditKitPiece`, and the server checks permission, range, quota and cost.
 *
 * @module
 */

import { defineLevel, type Game, type World } from "@toyart/engine";
import { type BuildMode, createBuildMode } from "@toyart/engine/kit";
import { defineExample } from "../define_example.ts";
import { ground, spawnPlayer } from "../example_scene.ts";

/** The Build Mode of each running example World (tests read it). */
const buildModes = new WeakMap<World, BuildMode>();

/** The Build Mode the example created for `world`, if it runs there. */
export function buildModeOf(world: World): BuildMode | undefined {
  return buildModes.get(world);
}

/** Creates and enters Build Mode once the crate Prefab has loaded. */
async function enterBuildMode(game: Game): Promise<void> {
  await game.assets.preload(["prefab.crate"]);
  const mode = createBuildMode(game, {
    palette: [
      { kind: "prefab", prefab: "prefab.crate", labelKey: "build.crate" },
      { kind: "kitPiece", kit: "kit.hedge", piece: "auto", labelKey: "build.hedge" },
    ],
    gridM: 1,
  });
  mode.enter();
  buildModes.set(game.world, mode);
}

/** The example: an open lawn to build crates and hedges on. */
export const buildModeExample = defineExample({
  name: "build-mode",
  titleKey: "examples.build-mode",
  doc: "Place crates and hedges with interact, remove them with dash, switch with menu left/right.",
  plugins: [],
  setup: enterBuildMode,
  level: defineLevel({
    name: "buildMode",
    perspective: "topDown",
    entities: [ground(20, 20)],
    setup(world) {
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 3 } });
    },
  }),
});
