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
  MEASURED_CASE_SECONDS,
  NO_READABILITY_FACTOR,
  shardVisualCases,
} from "./visual_shards.ts";
import { VISUAL_SHARD_COUNT } from "./ci_shards.ts";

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
  const glade = find("look-glade-ultra");
  // A viewpoint crop without a measured estimate: no readability capture.
  const crop: VisualCase = { ...glade, id: "look-glade-crop-ultra", viewpoint: "godrays-view" };
  assertEquals(estimatedCaseSeconds(crop), estimatedCaseSeconds(glade) * NO_READABILITY_FACTOR);
});

Deno.test("a measured case uses its own estimate, and names a manifest case", () => {
  assertEquals(estimatedCaseSeconds(find("look-glade-godrays-ultra")), 210);
  for (const id of Object.keys(MEASURED_CASE_SECONDS)) find(id);
});

/** Test-time limit of one visual job (CI: ~40 s of setup on top, under 8 minutes in all). */
const SHARD_LIMIT_SECONDS = 7 * 60;

/** The shard count CI uses. */
const SHARD_COUNT = VISUAL_SHARD_COUNT;

Deno.test("shards balance the estimate: within a quarter of the mean, or one costly case alone", () => {
  const seconds = estimatedShardSeconds(manifest.cases, SHARD_COUNT);
  const mean = seconds.reduce((sum, value) => sum + value, 0) / seconds.length;
  for (let i = 0; i < seconds.length; i++) {
    if (seconds[i] < mean * 1.25) continue;
    const cases = shardVisualCases(manifest.cases, { index: i + 1, count: SHARD_COUNT });
    assertEquals(cases.length, 1, `shard ${i + 1} over the mean: ${seconds.join(", ")}`);
  }
  assert(Math.max(...seconds) <= SHARD_LIMIT_SECONDS, `estimates ${seconds.join(", ")}`);
});

Deno.test("cases of one Level share a shard when the balance allows (one cold open)", () => {
  const shards = Array.from(
    { length: SHARD_COUNT },
    (_, i) => shardVisualCases(manifest.cases, { index: i + 1, count: SHARD_COUNT }),
  );
  const villageShards = shards.filter((cases) => cases.some((c) => c.level === "lookVillage"));
  const villageCases = manifest.cases.filter((c) => c.level === "lookVillage").length;
  assert(COLD_OPEN_SECONDS.lookVillage > 0);
  assert(
    villageShards.length < villageCases,
    `${villageCases} village cases in ${villageShards.length} shards`,
  );
});
