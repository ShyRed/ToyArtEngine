/**
 * `game.critical.walkable()` (M16 contract §10.1, §18.5): the Walkable Data of the Level's Chunk
 * or any stored Chunk, read from a `walkable` output or a `game` output of tag 203, cached per
 * decoded Chunk and undefined for incomplete grids.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import type { CriticalChunk, CriticalStepOutput } from "@toyart/core";
import { WalkableDataDescriptor } from "@toyart/net";
import { walkableGridFromCritical } from "@toyart/world";
import { criticalTestGame, testChunk, testSetting, useSetting } from "./critical_test_kit.ts";
import { WALKABLE_DATA_TAG, walkableOf } from "./critical_walkable.ts";

function grid(width = 4, depth = 4) {
  const cells = new Uint8Array(width * depth).fill(1);
  cells[0] = 0;
  return { cellSizeMm: 500, width, depth, cells };
}

function withOutput(base: CriticalChunk, output: unknown, chunk = base.chunk): CriticalChunk {
  const step = {
    stepId: "paths",
    generator: "walkable",
    generatorVersion: 1,
    seed: 1,
    output,
  } as unknown as CriticalStepOutput;
  return { ...base, chunk, outputs: [...base.outputs, step] };
}

Deno.test("the tag matches the generated WalkableData descriptor", () => {
  assertEquals(WALKABLE_DATA_TAG, WalkableDataDescriptor.tag);
});

Deno.test("walkableOf reads a game output of tag 203 and a walkable output", () => {
  const data = grid();
  const asGame = withOutput(testChunk(1), {
    kind: "game",
    tag: 203,
    name: "WalkableData",
    data,
  });
  const asBuiltIn = withOutput(testChunk(1), { kind: "walkable", data });

  for (const chunk of [asGame, asBuiltIn]) {
    const walkable = walkableOf(chunk)!;
    assertEquals(walkable.stepId, "paths");
    assertEquals(walkable.chunk, { x: 0, z: 0 });
    assertEquals([walkable.cellSizeMm, walkable.width, walkable.depth], [500, 4, 4]);
    assertStrictEquals(walkable.cells, data.cells);
    assertStrictEquals(walkableOf(chunk), walkable, "cached per decoded Chunk");
  }
});

Deno.test("walkableOf ignores missing, undecoded and incomplete walkable outputs", () => {
  assertEquals(walkableOf(testChunk(1)), undefined);
  const undecoded = { kind: "game", tag: 203, name: "", data: undefined };
  assertEquals(walkableOf(withOutput(testChunk(1), undecoded)), undefined);
  const short = { ...grid(), cells: new Uint8Array(3) };
  assertEquals(walkableOf(withOutput(testChunk(1), { kind: "walkable", data: short })), undefined);
  const otherTag = { kind: "game", tag: 10001, name: "Other", data: grid() };
  assertEquals(walkableOf(withOutput(testChunk(1), otherTag)), undefined);
});

Deno.test("game.critical.walkable answers for the Level's Chunk and any stored Chunk", async () => {
  const { game, store } = await criticalTestGame();
  try {
    useSetting(game, testSetting());
    const level = withOutput(testChunk(1), { kind: "walkable", data: grid() });
    const neighbour = withOutput(testChunk(1), { kind: "walkable", data: grid(2, 2) }, {
      x: 1,
      z: -2,
    });
    store.set(level);
    store.set(neighbour);
    game.step(1);

    const own = game.critical.walkable()!;
    assertEquals([own.width, own.depth], [4, 4]);
    assertStrictEquals(game.critical.walkable({ x: 0, z: 0 }), own);
    const other = game.critical.walkable({ x: 1, z: -2 })!;
    assertEquals([other.chunk, other.width], [{ x: 1, z: -2 }, 2]);
    assertEquals(game.critical.walkable({ x: 5, z: 5 }), undefined);

    const nav = walkableGridFromCritical(other, other.chunk);
    assertEquals([nav.originX, nav.originZ, nav.cellSize], [64, -128, 0.5]);
  } finally {
    game.stop();
  }
});
