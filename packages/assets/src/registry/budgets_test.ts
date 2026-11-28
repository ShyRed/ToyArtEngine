/**
 * Asset budgets (AST-10, PERF-02, M04 §10.5): bytes per category, TAE7008 once per category until
 * usage drops below 90 %, and the desktop/mobile defaults.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs, getLogger } from "@toyart/core";
import { createAssetRegistry } from "./asset_registry.ts";
import {
  budgetCategoryOf,
  createBudgetTracker,
  DEFAULT_ASSET_BUDGETS,
  defaultAssetBudgets,
} from "./budgets.ts";
import { assetRegistrySeams } from "./registry_seams.ts";
import { entryFor, manifestOf, memorySource, recordingLoader } from "./test_support.ts";

const MIB = 1024 * 1024;

Deno.test("the default budgets match PERF-02 (desktop without a coarse pointer)", () => {
  assertEquals(DEFAULT_ASSET_BUDGETS.desktop, {
    textureBytes: 1024 * MIB,
    meshBytes: 256 * MIB,
    dataBytes: 64 * MIB,
  });
  assertEquals(DEFAULT_ASSET_BUDGETS.mobile, {
    textureBytes: 256 * MIB,
    meshBytes: 96 * MIB,
    dataBytes: 32 * MIB,
  });
  assertEquals(defaultAssetBudgets(), DEFAULT_ASSET_BUDGETS.desktop); // Deno has no matchMedia
  assertEquals(
    ["mesh", "texture", "level", "data"].map((type) => budgetCategoryOf(type as "mesh")),
    ["mesh", "texture", "data", "data"],
  );
});

Deno.test("TAE7008 once per category, naming the largest Assets; re-armed below 90 %", () => {
  const logs = captureLogs();
  try {
    const tracker = createBudgetTracker(
      { textureBytes: 100, meshBytes: 1000, dataBytes: 1000 },
      getLogger("assets"),
    );
    tracker.add("texture.a", "texture", 60);
    tracker.add("texture.b", "texture", 50); // 110 > 100
    tracker.add("texture.c", "texture", 5); // still over: no second warning
    assertEquals(logs.records.length, 1);
    assertEquals(logs.records[0].level, "warn");
    assertEquals(logs.records[0].code, "TAE7008");
    assertEquals((logs.records[0].data as { largest: string[] }).largest, [
      "texture.a",
      "texture.b",
    ]);
    tracker.remove("texture.a"); // 55 < 90: re-armed
    tracker.add("texture.d", "texture", 50); // 105 > 100 again
    assertEquals(logs.records.length, 2);
    assertEquals(tracker.bytes(), { texture: 105, mesh: 0, data: 0 });
    assertEquals(tracker.bytesOf("texture.d"), 50);
  } finally {
    logs.dispose();
  }
});

Deno.test("the registry counts loader gpuBytes for meshes and file bytes for documents", async () => {
  const source = memorySource({ "imported/a.glb": "aaaa" });
  const registry = createAssetRegistry({
    source,
    budgets: { meshBytes: 150 },
    manifest: manifestOf({ "mesh.a": await entryFor("mesh", "imported/a.glb", "aaaa") }),
  });
  registry.registerLoader(recordingLoader("mesh", 200));
  const logs = captureLogs();
  try {
    const handle = registry.acquire("mesh.a");
    await handle.ready;
    assertEquals(registry.stats().bytes, { texture: 0, mesh: 200, data: 0 });
    assertEquals(registry.stats().budgets.meshBytes, 150);
    assertEquals(logs.records.filter((record) => record.code === "TAE7008").length, 1);
    assertEquals(assetRegistrySeams(registry).assets()[0].bytes, 200);
    handle.release();
    assetRegistrySeams(registry).endFrame();
    assertEquals(registry.stats().bytes.mesh, 0);
  } finally {
    logs.dispose();
  }
});
