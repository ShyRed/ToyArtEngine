/**
 * Visual shards (M21 contract §17.2): a partition of the manifest that keeps a series together
 * and balances the estimated CI time instead of the case count.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { readVisualManifest, type VisualCase } from "../../../tools/visual/visual_manifest.ts";
import {
  COLD_OPEN_SECONDS,
  estimatedCaseSeconds,
  estimatedShardSeconds,
  NO_READABILITY_FACTOR,
  shardVisualCases,
} from "./visual_shards.ts";

const manifest = await readVisualManifest(new URL("../baselines/manifest.json", import.meta.url));

function find(id: string): VisualCase {
  const found = manifest.cases.find((item) => item.id === id);
  if (found === undefined) throw new Error(`no case ${id}`);
  return found;
}

Deno.test("visual shards partition the cases and keep a series in one shard", () => {
  for (const count of [1, 3, 5, 8]) {
    const shards = Array.from(
      { length: count },
      (_, i) => shardVisualCases(manifest.cases, { index: i + 1, count }),
    );
    assertEquals(
      shards.flat().map((item) => item.id).sort(),
      manifest.cases.map((item) => item.id).sort(),
      `count ${count}`,
    );
    const holding = shards.filter((cases) => cases.some((c) => c.series === "impostor-fade"));
    assertEquals(holding.length, 1, `count ${count}: one shard holds the series`);
    assertEquals(holding[0].filter((c) => c.series === "impostor-fade").length, 4);
  }
  assertEquals(shardVisualCases(manifest.cases, null).length, manifest.cases.length);
});

Deno.test("a shard keeps the manifest order and is the same on every call", () => {
  const shard = { index: 2, count: 8 };
  const first = shardVisualCases(manifest.cases, shard).map((item) => item.id);
  const order = manifest.cases.map((item) => item.id).filter((id) => first.includes(id));
  assertEquals(first, order);
  assertEquals(shardVisualCases(manifest.cases, shard).map((item) => item.id), first);
});

Deno.test("a case without the readability capture is estimated cheaper", () => {
  const godRays = find("look-glade-godrays-ultra"); // a viewpoint crop: no readability capture
  const glade = find("look-glade-ultra");
  assertEquals(estimatedCaseSeconds(godRays), estimatedCaseSeconds(glade) * NO_READABILITY_FACTOR);
});

Deno.test("shards balance the estimate: no shard exceeds the mean by a quarter", () => {
  const seconds = estimatedShardSeconds(manifest.cases, 8);
  const mean = seconds.reduce((sum, value) => sum + value, 0) / seconds.length;
  assert(Math.max(...seconds) < mean * 1.25, `estimates ${seconds.join(", ")}`);
});

Deno.test("cases of one Level share a shard when the balance allows (one cold open)", () => {
  const shards = Array.from(
    { length: 8 },
    (_, i) => shardVisualCases(manifest.cases, { index: i + 1, count: 8 }),
  );
  const villageShards = shards.filter((cases) => cases.some((c) => c.level === "lookVillage"));
  const villageCases = manifest.cases.filter((c) => c.level === "lookVillage").length;
  assert(COLD_OPEN_SECONDS.lookVillage > 0);
  assert(
    villageShards.length < villageCases,
    `${villageCases} village cases in ${villageShards.length} shards`,
  );
});
