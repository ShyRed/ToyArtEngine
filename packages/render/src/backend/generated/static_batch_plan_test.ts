/**
 * Static Batch planning (§11.5): items filed by 64 m Chunk, debounced rebuilds, owner replacement
 * and removal.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import {
  REGENERATE_DEBOUNCE_MS,
  REGENERATE_MAX_WAIT_MS,
  StaticBatchPlan,
  staticChunkKey,
  type StaticItem,
  staticItemOf,
} from "./static_batch_plan.ts";

function item(name: string, x: number, z: number): StaticItem<string> {
  const matrix = new Float64Array(16);
  for (const diagonal of [0, 5, 10, 15]) matrix[diagonal] = 1;
  matrix[12] = x;
  matrix[14] = z;
  return staticItemOf(name, matrix);
}

const A = 1 as EntityId;
const B = 2 as EntityId;

Deno.test("static batches: Chunk Keys are 64 m cells, negative coordinates floor", () => {
  assertEquals(staticChunkKey(0, 0), "0,0");
  assertEquals(staticChunkKey(63.9, 64), "0,1");
  assertEquals(staticChunkKey(-0.1, -64.1), "-1,-2");
});

Deno.test("static batches: a Chunk is due 100 ms after its last change, once", () => {
  assertEquals(REGENERATE_DEBOUNCE_MS, 100);
  const plan = new StaticBatchPlan<string>();
  plan.setOwnerItems(A, [item("house", 1, 1), item("rock", 70, 1)], 0);
  assertEquals(plan.takeDue(50), []);
  plan.setOwnerItems(B, [item("well", 2, 2)], 60);
  assertEquals(plan.takeDue(110), ["1,0"], "chunk 0,0 changed again at 60 ms");
  assertEquals(plan.takeDue(160), ["0,0"]);
  assertEquals(plan.takeDue(500), []);
  assertEquals(plan.itemsOf("0,0").map((i) => i.mesh), ["house", "well"]);
});

Deno.test("static batches: replacing or removing an owner re-dirties its Chunks", () => {
  const plan = new StaticBatchPlan<string>();
  plan.setOwnerItems(A, [item("house", 1, 1)], 0);
  plan.takeDue(200);
  plan.setOwnerItems(A, [item("tower", 1, 1)], 300);
  assertEquals(plan.dirty, true);
  assertEquals(plan.takeDue(400), ["0,0"]);
  assertEquals(plan.itemsOf("0,0").map((i) => i.mesh), ["tower"]);
  plan.removeOwner(A, 500);
  assertEquals(plan.hasOwner(A), false);
  assertEquals(plan.takeDue(600), ["0,0"], "the emptied Chunk is due so its batch is removed");
  assertEquals(plan.itemsOf("0,0"), []);
});

Deno.test("static batches: changes every Frame never starve a Chunk past the max wait", () => {
  assertEquals(REGENERATE_MAX_WAIT_MS, 500);
  const plan = new StaticBatchPlan<string>();
  let due: readonly string[] = [];
  let time = 0;
  for (; time <= 1000 && due.length === 0; time += 16) {
    plan.setOwnerItems(A, [item("cart", 1 + time / 100, 1)], time); // moves every Frame
    due = plan.takeDue(time);
  }
  assertEquals(due, ["0,0"]);
  assert(time - 16 >= 500 && time - 16 < 520, `due at ${time - 16} ms`);
  assertEquals([...plan.chunksOf(A)], ["0,0"]);
});

Deno.test("static batches: settled generation makes every dirty Chunk due without the debounce", () => {
  const plan = new StaticBatchPlan<string>();
  plan.setOwnerItems(A, [item("a", 10, 10)], 0);
  plan.setOwnerItems(B, [item("b", 70, 10)], 5);
  assertEquals(plan.takeDue(10), [], "jobs still in flight: the debounce holds");
  assertEquals([...plan.takeDue(10, true)].sort(), ["0,0", "1,0"], "settled: due at once");
  assertEquals(plan.takeDue(10, true), [], "clean Chunks are not due again");
  assertEquals(plan.dirty, false);
});

Deno.test("static batches: a Chunk's items come in owner order, whatever order they arrived in", () => {
  const plan = new StaticBatchPlan<string>();
  plan.setOwnerItems(B, [item("b", 10, 10)], 0);
  plan.setOwnerItems(A, [item("a1", 12, 10), item("a2", 14, 10)], 0);
  // The same merge job on every load, so its result is found in the Generation Cache.
  assertEquals(plan.itemsOf("0,0").map((entry) => entry.mesh), ["a1", "a2", "b"]);
});
