/**
 * The kit's `navMap` Resource (M16 contract §10.3): Chunks with Walkable Data are added under
 * their Chunk Key and removed when their data goes; Game grids stay; the feed reads both decoded
 * shapes of the walkable output.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { CriticalChunk } from "@toyart/core";
import { createNavMap, createWalkableGrid, findPath } from "@toyart/world";
import { createGame } from "../../create_game.ts";
import type { GameBase } from "../../game.ts";
import { resolveKitOptions } from "../kit_options.ts";
import { createNavFeedState, syncNavMap } from "./nav_map_resource.ts";
import { createNavPlugin } from "./nav_plugin.ts";
import { WALKABLE_DATA_TAG, walkableOutputOf } from "./walkable_output.ts";

/** Critical Data of one Chunk with a 4 × 4 walkable output (cells all `fill`). */
function chunkWith(x: number, z: number, fill: number, named = false): CriticalChunk {
  const data = { cellSizeMm: 16000, width: 4, depth: 4, cells: new Uint8Array(16).fill(fill) };
  const output = named
    ? { kind: "walkable", data }
    : { kind: "game", tag: WALKABLE_DATA_TAG, name: "WalkableData", data };
  return {
    worldId: "w",
    level: "level.yard",
    chunk: { x, z },
    revision: 1,
    recipe: "recipe.yard",
    outputs: [{
      stepId: "walk",
      generator: "walkable",
      generatorVersion: 1,
      seed: 1,
      output: output as CriticalChunk["outputs"][number]["output"],
    }],
  };
}

Deno.test("walkableOutputOf reads the tagged Game payload and the named output", () => {
  assertEquals(walkableOutputOf(chunkWith(0, 0, 1))?.width, 4);
  assertEquals(walkableOutputOf(chunkWith(0, 0, 1, true))?.depth, 4);
  assertEquals(walkableOutputOf({ ...chunkWith(0, 0, 1), outputs: [] }), undefined);
});

Deno.test("syncNavMap adds Chunk grids by key, replaces changed data, removes gone Chunks", () => {
  const map = createNavMap();
  const state = createNavFeedState();
  map.add(
    "game.arena",
    createWalkableGrid({
      originX: -100,
      originZ: -100,
      cellSize: 16,
      width: 1,
      depth: 1,
    }),
  );
  const a = chunkWith(0, 0, 1);
  const b = chunkWith(1, 0, 1);
  assertEquals(syncNavMap(map, state, [a, b]), true);
  assertEquals([map.isWalkable(10, 10), map.isWalkable(70, 10)], [true, true]);
  assertEquals(syncNavMap(map, state, [a, b]), false, "same data: no change");
  const shut = chunkWith(1, 0, 0);
  syncNavMap(map, state, [a, shut]);
  assertEquals(map.isWalkable(70, 10), false);
  syncNavMap(map, state, [a]);
  assertEquals([map.isWalkable(70, 10), map.isWalkable(-99, -99)], [false, true]);
  assertEquals([...state.fed.keys()], ["0,0"]);
});

Deno.test("kitNav feeds the navMap Resource from game.critical", () => {
  const game = createGame({ headless: true, plugins: [createNavPlugin(resolveKitOptions())] });
  try {
    let current: CriticalChunk | undefined = chunkWith(0, 0, 1);
    const critical = Object.create(game.critical, { current: { value: () => current } });
    game.world.resource("gameLink").game = Object.create(game, {
      critical: { value: critical },
    }) as GameBase;
    game.step();
    const map = game.world.resource("navMap");
    const out: { x: number; y: number; z: number }[] = [];
    assertEquals(findPath(map, { x: 1, y: 0, z: 1 }, { x: 60, y: 0, z: 60 }, out), "found");
    current = undefined;
    game.step();
    assertEquals(map.isWalkable(1, 1), false);
  } finally {
    game.stop();
  }
});
