/**
 * The Level shard of the M21 e2e specs (M21 contract §20.2): parsing `TOYART_E2E_LEVELS` and
 * `TOYART_E2E_QUALITIES`, and selecting Levels and Qualities.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  inLevelShard,
  inQualityShard,
  lookLevelPlan,
  parseLevelShard,
  shardQualities,
} from "./level_shard.ts";

const ALL = ["low", "medium", "high", "ultra"] as const;

Deno.test("an unset or empty shard takes every Level and Quality", () => {
  for (const shard of [parseLevelShard(undefined, undefined), parseLevelShard("", " , ")]) {
    assertEquals(shard, { levels: undefined, qualities: undefined });
    assert(inLevelShard(shard, "lookGlade"));
    assertEquals(shardQualities(shard, ALL), [...ALL]);
  }
});

Deno.test("a shard takes only its Levels, and its Qualities in Quality order", () => {
  const shard = parseLevelShard("lookGlade, lookMeadow", "ultra,high");
  assert(inLevelShard(shard, "lookGlade"));
  assert(inLevelShard(shard, "lookMeadow"));
  assert(!inLevelShard(shard, "lookVillage"));
  assertEquals(shardQualities(shard, ALL), ["high", "ultra"]);
});

Deno.test("inQualityShard takes every Quality when unset, else only the shard's", () => {
  assert(inQualityShard(parseLevelShard("lookGlade", undefined), "high"));
  const low = parseLevelShard("lookGlade", "low,medium");
  assert(inQualityShard(low, "medium"));
  assert(!inQualityShard(low, "high"), "a render node at high runs in the other shard");
});

Deno.test("lookLevelPlan opens at high for the warm-up when the shard checks high", () => {
  assertEquals(lookLevelPlan(parseLevelShard(undefined, undefined), "lookMeadow", ALL), {
    qualities: ["high", "low", "medium", "ultra"],
    warmUp: true,
  });
  assertEquals(lookLevelPlan(parseLevelShard("lookGlade", "low,medium"), "lookGlade", ALL), {
    qualities: ["low", "medium"],
    warmUp: false,
  });
  assertEquals(lookLevelPlan(parseLevelShard("lookGlade", "ultra,high"), "lookGlade", ALL), {
    qualities: ["high", "ultra"],
    warmUp: true,
  });
  assertEquals(lookLevelPlan(parseLevelShard("lookGlade", undefined), "lookMeadow", ALL), null);
  assertEquals(lookLevelPlan(parseLevelShard("lookGlade", "potato"), "lookGlade", ALL), null);
});
