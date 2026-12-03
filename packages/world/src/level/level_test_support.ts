/**
 * Shared fixtures of the Level tests (not shipped API): a Level using the fixture Prefabs and a
 * started headless Game over in-memory content.
 *
 * @module
 */

import { createGame, setLogLevel } from "@toyart/engine";
import { memoryAssets, prefabFixtures } from "../test_support.ts";

// The fixture crate-stack nests crates with fixed rigid bodies under parents (TAE6104 per crate, by
// design of the M04 fixture); keep the Level tests' output readable.
setLogLevel("physics", "error");

/** A Level using the fixture Prefabs. */
export function yardLevel(
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    type: "level",
    formatVersion: 5,
    id: "level.yard",
    name: "yard",
    settings: { perspective: "full3d" },
    componentVersions: {
      atSpawnPoint: 1,
      camera: 1,
      mesh: 1,
      spawnPoint: 1,
      transform: 1,
    },
    entities: [
      { id: "floor", transform: {}, mesh: { shape: "box", size: { x: 10, y: 0.2, z: 10 } } },
      { id: "player", transform: { position: { x: 1, y: 0.5, z: 0 } }, atSpawnPoint: {} },
      { id: "camera", camera: { follow: "player" } },
      {
        id: "crate-1",
        $prefab: "prefab.toy-crate",
        transform: { position: { x: 2, y: 0, z: -1 } },
        $overrides: { lid: { mesh: { color: "collectible" } } },
      },
      {
        id: "stack",
        $prefab: "prefab.crate-stack",
        transform: { position: { x: -3, y: 0, z: 0 } },
      },
      {
        id: "spawn-door",
        transform: { position: { x: 5, y: 0.5, z: 5 } },
        spawnPoint: { name: "door" },
      },
    ],
    ...overrides,
  };
}

/** A started headless Game whose registry holds the fixture Prefabs and `levels`. */
export async function levelGame(
  levels: readonly Record<string, unknown>[],
  options: Record<string, unknown> = {},
) {
  const assets = await memoryAssets([...(await prefabFixtures()), ...levels]);
  const game = createGame({ headless: true, assets, ...options });
  await game.start();
  return { game, content: assets.content };
}
