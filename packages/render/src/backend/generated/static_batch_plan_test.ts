/**
 * Static Batch planning (§11.5): items filed by 64 m Chunk, debounced rebuilds, owner replacement
 * and removal.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import {
  REGENERATE_DEBOUNCE_MS,
  StaticBatchPlan,
  staticChunkKey,
  type StaticItem,
} from "./static_batch_plan.ts";

function item(name: string, x: number, z: number): StaticItem<string> {
  const matrix = new Float32Array(16);
  for (const diagonal of [0, 5, 10, 15]) matrix[diagonal] = 1;
  matrix[12] = x;
  matrix[14] = z;
  return { mesh: name, matrix };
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
