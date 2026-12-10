/**
 * The `asset-loads` Work Queue (QA-24, M24 contract §3.4): every load in flight counts until it
 * settles, failed ones included, and the assets Plugin registers the queue in the World.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs, createSimulation } from "@toyart/core";
import { createAssetsPlugin } from "../assets_plugin.ts";
import { createAssetRegistry } from "./asset_registry.ts";
import { assetRegistrySeams } from "./registry_seams.ts";
import { entryFor, manifestOf, memorySource, noteFormat, noteText } from "./test_support.ts";

Deno.test("asset-loads counts loads until they settle, failed ones too", async () => {
  const text = noteText("data.hello", "hi");
  const registry = createAssetRegistry({
    source: memorySource({ "notes/hello.note.json": text }),
    manifest: manifestOf({
      "data.hello": await entryFor("data", "notes/hello.note.json", text),
      "data.missing": await entryFor("data", "notes/missing.note.json", text),
    }),
  });
  registry.formats.register(noteFormat);
  const loads = assetRegistrySeams(registry).loads;
  assertEquals([loads.name, loads.pending(), loads.completed()], ["asset-loads", 0, 0]);
  const logs = captureLogs();
  try {
    const hello = registry.acquire("data.hello");
    const missing = registry.acquire("data.missing");
    assertEquals(loads.pending(), 2);
    await loads.whenIdle();
    assertEquals([loads.pending(), loads.completed()], [0, 2]);
    assertEquals([hello.status, missing.status], ["ready", "failed"]);
    hello.release();
    missing.release();
  } finally {
    logs.dispose();
  }
});

Deno.test("the assets Plugin registers asset-loads and unregisters it with the World", () => {
  const simulation = createSimulation({ plugins: [createAssetsPlugin()] });
  const work = simulation.world.resource("workQueues");
  assertEquals(work.list().map((queue) => queue.name), ["asset-loads"]);
  simulation.dispose();
  assertEquals(work.list(), []);
});
