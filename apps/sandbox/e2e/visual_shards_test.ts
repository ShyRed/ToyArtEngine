/**
 * Visual shards (M21 contract §17.2, M24 §7.2): a partition of the manifest that keeps a series
 * together and balances the measured CI seconds of `shard_weights.json` instead of the case count.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { readVisualManifest, type VisualCase } from "../../../tools/visual/visual_manifest.ts";
import {
  estimatedCaseSeconds,
  estimatedShardSeconds,
  runsFakeQueueTest,
  shardVisualCases,
} from "./visual_shards.ts";
import { balanceByWeight, SHARD_WEIGHTS } from "./shard_weights.ts";
import { VISUAL_SHARD_COUNT } from "./ci_shards.ts";

const manifest = await readVisualManifest(new URL("../baselines/manifest.json", import.meta.url));

function find(id: string): VisualCase {
  const found = manifest.cases.find((item) => item.id === id);
  if (found === undefined) throw new Error(`no case ${id}`);
  return found;
}

Deno.test("visual shards partition the cases and keep a series in one shard", () => {
  for (const count of [1, 3, 5, 8, VISUAL_SHARD_COUNT]) {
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

Deno.test("a case's estimate is its measured weight, else the visual fallback", () => {
  assertEquals(
    estimatedCaseSeconds(find("look-glade-ultra")),
    SHARD_WEIGHTS.visual["look-glade-ultra"],
  );
  const unknown: VisualCase = { ...find("look-glade-ultra"), id: "a-case-without-a-weight" };
  assertEquals(estimatedCaseSeconds(unknown), SHARD_WEIGHTS.fallbackSeconds.visual);
});

Deno.test("every weight names a manifest case", () => {
  for (const id of Object.keys(SHARD_WEIGHTS.visual)) find(id);
});

Deno.test("balanceByWeight puts the heaviest unit first into the emptiest shard", () => {
  const units = [
    { items: ["a"], seconds: 10 },
    { items: ["b"], seconds: 30 },
    { items: ["c", "d"], seconds: 20 },
    { items: ["e"], seconds: 10 },
  ];
  assertEquals(balanceByWeight(units, 2), [["b", "e"], ["c", "d", "a"]]);
  assertEquals(balanceByWeight(units, 1), [["b", "c", "d", "a", "e"]]);
});

/**
 * Every SwiftShader shard's cases at most 8.5 minutes, so the job stays under 10 minutes with its
 * 1 to 1.5 minutes of setup, build and browser start (M22 §19.1, Implementation note (CI); M24
 * §7.2 had 6.5 minutes before the cases were measured: `look-glade-ultra` alone takes 8 minutes).
 */
const SHARD_LIMIT_SECONDS = 8.5 * 60;

Deno.test("shards balance the weights: within a quarter of the mean, or one costly case alone", () => {
  const seconds = estimatedShardSeconds(manifest.cases, VISUAL_SHARD_COUNT);
  const mean = seconds.reduce((sum, value) => sum + value, 0) / seconds.length;
  for (let i = 0; i < seconds.length; i++) {
    if (seconds[i] < mean * 1.25) continue;
    const cases = shardVisualCases(manifest.cases, { index: i + 1, count: VISUAL_SHARD_COUNT });
    assertEquals(cases.length, 1, `shard ${i + 1} over the mean: ${seconds.join(", ")}`);
  }
  assert(Math.max(...seconds) <= SHARD_LIMIT_SECONDS, `estimates ${seconds.join(", ")}`);
});

Deno.test("the QA-24 fake-queue test runs unsharded or on the last visual shard only", () => {
  assert(runsFakeQueueTest(null));
  const runs = Array.from(
    { length: VISUAL_SHARD_COUNT },
    (_, i) => runsFakeQueueTest({ index: i + 1, count: VISUAL_SHARD_COUNT }),
  );
  assertEquals(runs.filter(Boolean).length, 1);
  assert(runs[VISUAL_SHARD_COUNT - 1], "the last shard, not the one with the slowest case");
});
