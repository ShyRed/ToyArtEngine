/**
 * Test support for the engine's Critical Data code: an in-memory `CriticalDataStore`, a sample
 * Chunk (terrain, layout, placements), a step Recipe registered as the Level Recipe and a started
 * headless Game wired to them. Not exported from the package.
 *
 * Internal module.
 *
 * @module
 */

import {
  type CriticalChunk,
  type CriticalDataStore,
  type GameplayObject,
  LAYOUT_CELL,
  type LayoutGrid,
  type TerrainField,
} from "@toyart/core";
import { type RecipeDocument, recipesOf } from "@toyart/procgen";
import { createGame, type HeadlessGame } from "../../mod.ts";
import {
  type CriticalConnectivity,
  type LevelRecipeSettingData,
  setWorkingLevelRecipe,
  useCriticalConnectivity,
  useCriticalDataStore,
} from "./critical_runtime.ts";

/** A writable {@link CriticalDataStore} for tests. */
export interface TestCriticalStore extends CriticalDataStore {
  set(chunk: CriticalChunk): void;
  fail(chunk: { x: number; z: number }, code: string, message: string): void;
  clear(): void;
}

/** Creates an empty {@link TestCriticalStore}. */
export function createTestCriticalStore(): TestCriticalStore {
  const chunks = new Map<string, CriticalChunk>();
  const failures = new Map<string, { code: string; message: string }>();
  const key = (chunk: { readonly x: number; readonly z: number }) => `${chunk.x},${chunk.z}`;
  let revision = 0;
  return {
    get: (chunk) => chunks.get(key(chunk)),
    failure: (chunk) => failures.get(key(chunk)),
    get revision() {
      return revision;
    },
    heightAt: () => undefined,
    set(chunk) {
      chunks.set(key(chunk.chunk), chunk);
      failures.delete(key(chunk.chunk));
      revision++;
    },
    fail(chunk, code, message) {
      failures.set(key(chunk), { code, message });
      revision++;
    },
    clear() {
      chunks.clear();
      failures.clear();
      revision++;
    },
  };
}

/** A flat 5 × 5 terrain at `height` m with a slope of `slope` m per m along x. */
export function testTerrain(height = 0, slope = 0): TerrainField {
  const samples = 5;
  const heights = new Float32Array(samples * samples);
  for (let z = 0; z < samples; z++) {
    for (let x = 0; x < samples; x++) heights[z * samples + x] = height + slope * x * 16;
  }
  return {
    samples,
    heights,
    materials: new Uint8Array(samples * samples),
    materialNames: ["grass"],
  };
}

/** A 4 × 4 layout of 2 m cells at (20, 20): a wall row at z 0, floors behind it. */
export function testLayout(wallKit = "kit.hedge"): LayoutGrid {
  const W = LAYOUT_CELL.wall;
  const F = LAYOUT_CELL.floor;
  return {
    cellSize: 2,
    columns: 4,
    rows: 4,
    origin: { x: 20, z: 20 },
    floorY: 0,
    wallHeight: 2.5,
    cells: new Uint8Array([W, W, W, W, F, F, F, F, F, F, F, F, 0, 0, 0, 0]),
    rooms: [{ id: 0, x: 0, z: 1, width: 4, depth: 2, kind: "start" }],
    floorKit: "kit.stone-path",
    wallKit,
  };
}

/** A tree (capsule), a chest (box) and a spawn point, Chunk-local. */
export function testObjects(treeRecipe = "tree.round-oak"): GameplayObject[] {
  return [
    {
      id: 0,
      type: "spawnPoint",
      recipe: "",
      position: { x: 10, y: 0, z: 10 },
      yaw: 0,
      variantSeed: 1,
      proxy: { kind: "none" },
      loot: "",
    },
    {
      id: 1,
      type: "tree",
      recipe: treeRecipe,
      position: { x: 40, y: 0, z: 40 },
      yaw: Math.PI / 2,
      variantSeed: 7,
      proxy: { kind: "capsule", radius: 0.35, height: 3 },
      loot: "",
    },
    {
      id: 2,
      type: "chest",
      recipe: "",
      position: { x: 30, y: 0, z: 50 },
      yaw: 0,
      variantSeed: 9,
      proxy: { kind: "box", size: { x: 0.8, y: 0.6, z: 0.5 } },
      loot: "chest.common",
    },
  ];
}

/** A Chunk (0, 0) of the test Recipe with terrain, layout and placements. */
export function testChunk(
  revision: number,
  options: { terrain?: TerrainField; wallKit?: string; treeRecipe?: string } = {},
): CriticalChunk {
  const seed = 1;
  return {
    worldId: "w1",
    level: "level.critical-test",
    chunk: { x: 0, z: 0 },
    revision,
    recipe: TEST_RECIPE,
    outputs: [
      {
        stepId: "maze",
        generator: "layout",
        generatorVersion: 1,
        seed,
        output: { kind: "layout", data: testLayout(options.wallKit) },
      },
      {
        stepId: "terrain",
        generator: "terrain",
        generatorVersion: 1,
        seed,
        output: { kind: "terrain", data: options.terrain ?? testTerrain() },
      },
      {
        stepId: "objects",
        generator: "placements",
        generatorVersion: 1,
        seed,
        output: { kind: "placements", data: { objects: testObjects(options.treeRecipe) } },
      },
    ],
  };
}

/** The test Level Recipe's name. */
export const TEST_RECIPE = "yard.critical-test";

/** A step Recipe with three critical steps and one cosmetic `decorScatter` step. */
export function testRecipeDocument(): RecipeDocument {
  const critical = (id: string, generator: string) => ({
    id,
    side: "critical" as const,
    generator,
    generatorVersion: 1,
    params: {},
    input: { points: null, avoid: [] },
    place: [],
  });
  return {
    type: "recipe",
    formatVersion: 1,
    name: TEST_RECIPE,
    doc: "Test Level Recipe.",
    tags: [],
    generator: null,
    generatorVersion: null,
    extends: null,
    seed: null,
    params: {},
    steps: [
      critical("maze", "layout"),
      critical("terrain", "terrain"),
      critical("objects", "placements"),
      {
        id: "grass",
        side: "cosmetic",
        generator: "decorScatter",
        generatorVersion: 1,
        params: {},
        input: { points: null, avoid: [] },
        place: [],
      },
    ],
  };
}

/** The test setting (seed 7) with `overrides`. */
export function testSetting(
  overrides: Readonly<Record<string, number | string | boolean>> = {},
): LevelRecipeSettingData {
  return { name: TEST_RECIPE, seed: 7, overrides };
}

/** A started headless Game with the test store, the test Recipe and `connectivity`. */
export async function criticalTestGame(
  connectivity: CriticalConnectivity = "inRoom",
): Promise<{ game: HeadlessGame; store: TestCriticalStore }> {
  const game = createGame({ headless: true, perspective: "full3d" });
  await game.start();
  const store = createTestCriticalStore();
  useCriticalDataStore(game.world, store);
  useCriticalConnectivity(game.world, () => connectivity);
  recipesOf(game.world).register(testRecipeDocument(), "project");
  return { game, store };
}

/** Uses `setting` as the Level's working Level Recipe setting. */
export function useSetting(
  game: HeadlessGame,
  setting: LevelRecipeSettingData | null | undefined,
): void {
  setWorkingLevelRecipe(game.world, setting);
}
