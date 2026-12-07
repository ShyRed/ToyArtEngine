/**
 * Built-in `WalkableData` (tag 203, `walkable@1`, M16 §10.1): decoded into the `walkable` output
 * kind without a Game descriptor; a wrong cell count is TAE8119.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { encodePayload } from "../game/descriptors.ts";
import { type CriticalData, WalkableDataDescriptor } from "../generated/protocol.g.ts";
import { decodeCriticalChunk, WALKABLE_DATA_TAG } from "./critical_decode.ts";

function walkableMessage(cells: Uint8Array, width: number, depth: number): CriticalData {
  return {
    worldId: "level.yard",
    level: "level.yard",
    chunkX: 0,
    chunkZ: 0,
    revision: 1,
    recipe: "recipe.yard",
    outputs: [{
      stepId: "walkable",
      generator: "walkable",
      generatorVersion: 1,
      seed: 7,
      dataTag: WALKABLE_DATA_TAG,
      payload: encodePayload(WalkableDataDescriptor.payload, {
        cellSizeMm: 300,
        width,
        depth,
        cells,
      }),
    }],
  };
}

Deno.test("WalkableData decodes into a walkable output without a Game descriptor", () => {
  const unknown: number[] = [];
  const chunk = decodeCriticalChunk(walkableMessage(Uint8Array.of(1, 0, 1, 1, 0, 1), 3, 2), {
    formats: new Map(),
    onUnknownTag: (tag) => unknown.push(tag),
  });
  assertEquals(WALKABLE_DATA_TAG, 203);
  assertEquals(unknown, []);
  const output = chunk.outputs[0].output;
  if (output.kind !== "walkable") throw new Error(output.kind);
  assertEquals(output.data.cellSizeMm, 300);
  assertEquals([output.data.width, output.data.depth], [3, 2]);
  assertEquals([...output.data.cells], [1, 0, 1, 1, 0, 1]);
});

Deno.test("WalkableData with the wrong cell count is TAE8119", () => {
  const error = assertThrows(() =>
    decodeCriticalChunk(walkableMessage(Uint8Array.of(1, 1, 1), 2, 2), {
      formats: new Map(),
      onUnknownTag: () => {},
    })
  );
  assertEquals(isToyArtError(error) ? error.code : "", "TAE8119");
});
