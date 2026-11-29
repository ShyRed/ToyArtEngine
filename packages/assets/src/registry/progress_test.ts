/**
 * Loading progress (AST-12, M04 §10.5, §10.8): `preload` reports after every item by manifest bytes
 * (items when every size is 0), ends at 100 %, never rejects for failed Assets and releases its
 * handles when aborted.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { createAssetRegistry } from "./asset_registry.ts";
import { createProgressTracker, type LoadProgress } from "./progress.ts";
import { assetRegistrySeams } from "./registry_seams.ts";
import { entryFor, manifestOf, memorySource, recordingLoader } from "./test_support.ts";

Deno.test("the tracker reports by bytes, by items when every size is 0, and 1 for no items", () => {
  const reports: LoadProgress[] = [];
  const tracker = createProgressTracker([100, 300], (progress) => reports.push(progress));
  tracker.finish(300);
  tracker.finish(100);
  assertEquals(reports.map((report) => report.fraction), [0.75, 1]);
  assertEquals(reports[1], {
    loadedItems: 2,
    totalItems: 2,
    loadedBytes: 400,
    totalBytes: 400,
    fraction: 1,
  });
  const byItems = createProgressTracker([0, 0, 0, 0], undefined);
  byItems.finish(0);
  assertEquals(byItems.current().fraction, 0.25);
  assertEquals(createProgressTracker([], undefined).current().fraction, 1);
});

Deno.test("preload reports after every item, ends at 100 % and lists failed Assets without rejecting", async () => {
  const source = memorySource({ "imported/a.glb": "aaaa", "imported/b.glb": "bbbbbbbbbbbb" });
  const registry = createAssetRegistry({
    source,
    manifest: manifestOf({
      "mesh.a": await entryFor("mesh", "imported/a.glb", "aaaa"),
      "mesh.b": await entryFor("mesh", "imported/b.glb", "bbbbbbbbbbbb"),
    }),
  });
  registry.registerLoader(recordingLoader("mesh"));
  const reports: LoadProgress[] = [];
  const logs = captureLogs();
  const group = await registry.preload(["mesh.a", "mesh.b", "mesh.missing", "mesh.a"], {
    onProgress: (progress) => reports.push(progress),
  });
  logs.dispose();
  assertEquals(group.ids, ["mesh.a", "mesh.b", "mesh.missing"]);
  assertEquals(group.failed, ["mesh.missing"]);
  assertEquals(reports.length, 3);
  assertEquals(reports.map((report) => report.loadedItems), [1, 2, 3]);
  assertEquals(reports[2].totalBytes, 16);
  assertEquals(reports[2].fraction, 1);
  group.release();
  assertEquals(assetRegistrySeams(registry).endFrame(), 3);
});

Deno.test("preload of nothing reports 100 % once; an aborted preload releases its handles and rejects", async () => {
  const registry = createAssetRegistry({
    source: Object.assign(memorySource({ "imported/a.glb": "a" }), { delayMs: 20 }),
    manifest: manifestOf({ "mesh.a": await entryFor("mesh", "imported/a.glb", "a") }),
  });
  registry.registerLoader(recordingLoader("mesh"));
  const reports: LoadProgress[] = [];
  const empty = await registry.preload([], { onProgress: (progress) => reports.push(progress) });
  assertEquals([empty.ids, reports.map((report) => report.fraction)], [[], [1]]);
  const controller = new AbortController();
  const pending = registry.preload(["mesh.a"], { signal: controller.signal });
  controller.abort(new Error("level request replaced"));
  const error = await assertRejects(() => pending);
  assert(String(error).includes("level request replaced"));
  assertEquals(assetRegistrySeams(registry).assets()[0].refs, 0);
  assertEquals(assetRegistrySeams(registry).endFrame(), 1);
});
