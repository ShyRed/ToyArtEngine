/**
 * Model slots of render sync (AST-13, REN-28, M04 §12.1, §12.7; exit criterion 4, render side):
 * a missing Asset draws the checker toy block and logs TAE7004 once with the Asset ID and the
 * Stable ID; a loading Asset draws only its blob shadow sized from the manifest bounds; a failed
 * load falls back to the block; a changed manifest entry swaps the block for the model; and one
 * renderable per Entity by precedence model > paperCutout > mesh (TAE2015).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertExists } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { modelSyncSetup, toyEntry } from "./model_sync_kit.ts";

const counts = () => ({ static: 0, skinned: 0, placeholders: 0, loading: 0 });

Deno.test("a missing Asset draws the checker toy block and logs TAE7004 once over 10 Frames", async () => {
  const { simulation, sync, run } = await modelSyncSetup();
  const logs = captureLogs();
  try {
    const pedestal = simulation.world.spawn({
      transform: {},
      model: { asset: "mesh.prop-new" },
      uid: { value: "drop-pedestal" },
    });
    for (let i = 0; i < 10; i++) run();
    const slot = sync.models.slotOf(pedestal.id)!;
    assertEquals(slot.state, "placeholder");
    assertExists(slot.placeholder);
    assert(slot.object.children.includes(slot.placeholder.mesh), "the block is drawn");
    assertEquals(slot.placeholder.size.x, 0.6, "unknown Asset: 0.6 m block");
    assertEquals(sync.modelCounts(counts()).placeholders, 1);
    const missing = logs.records.filter((record) => record.code === "TAE7004");
    assertEquals(missing.length, 1);
    const details = missing[0].data as Record<string, unknown>;
    assertEquals(details.assetId, "mesh.prop-new");
    assertEquals(details.uid, "drop-pedestal");
    assertEquals(details.entity, pedestal.id);
    assert(sync.hulls.hullOf(slot.placeholder.hull) !== undefined, "the block is always outlined");
  } finally {
    logs.dispose();
  }
});

Deno.test("an empty asset (a freshly added model) draws the block and logs nothing", async () => {
  const { simulation, sync, run } = await modelSyncSetup();
  const logs = captureLogs();
  try {
    const fresh = simulation.world.spawn({ transform: {}, model: { asset: "" } });
    for (let i = 0; i < 3; i++) run();
    assertEquals(sync.models.slotOf(fresh.id)!.state, "placeholder");
    assertEquals(logs.records.map((record) => record.code), [], 'no TAE7001 or TAE7004 for ""');
  } finally {
    logs.dispose();
  }
});

Deno.test("a loading Asset draws only its blob shadow from the manifest bounds, then the model", async () => {
  const setup = await modelSyncSetup();
  setup.source.delayMs = 30;
  const toy = setup.simulation.world.spawn({
    transform: {},
    model: { asset: "mesh.char-windup-toy" },
    readability: { role: "player" },
  });
  setup.run();
  const slot = setup.sync.models.slotOf(toy.id)!;
  assertEquals(slot.state, "loading");
  assertEquals(slot.object.children.length, 0, "no mesh, no placeholder flash");
  assertEquals(setup.sync.modelCounts(counts()).loading, 1);
  const entry = await toyEntry();
  const bounds = (entry.meta as { bounds: { min: { x: number }; max: { x: number } } }).bounds;
  assertAlmostEquals(slot.footprintX, bounds.max.x - bounds.min.x, 1e-9);
  assertEquals(setup.sync.blobs.mesh.count, 1, "the blob shadow is drawn while loading");
  await setup.settle();
  setup.run();
  assertEquals(slot.state, "ready");
  assertEquals(setup.sync.modelCounts(counts()), {
    static: 0,
    skinned: 1,
    placeholders: 0,
    loading: 0,
  });
  assertEquals(slot.object.children.length, 1);
});

Deno.test("a failed load draws the block; a changed manifest entry swaps it for the model", async () => {
  const setup = await modelSyncSetup();
  const logs = captureLogs();
  try {
    setup.failNextLoad("broken GLB");
    const toy = setup.simulation.world.spawn({
      transform: {},
      model: { asset: "mesh.char-windup-toy" },
    });
    setup.run();
    await setup.settle();
    setup.run();
    const slot = setup.sync.models.slotOf(toy.id)!;
    assertEquals(slot.state, "placeholder");
    assert(slot.placeholder!.size.y > 0.9, "sized to the manifest bounds");
    assertEquals(logs.records.filter((record) => record.code === "TAE7004").length, 1);
    const entry = await toyEntry();
    setup.assets.registerEntry("mesh.char-windup-toy", {
      ...entry,
      hash: `sha256-${"1".repeat(64)}`,
    });
    await setup.settle();
    setup.run();
    assertEquals(slot.state, "ready");
    assertEquals(slot.placeholder, null);
    assert(slot.instance !== null && slot.object.children.includes(slot.instance.root));
  } finally {
    logs.dispose();
  }
});

Deno.test("one renderable per Entity: model > paperCutout > mesh, TAE2015 once per Entity", async () => {
  const setup = await modelSyncSetup();
  const logs = captureLogs();
  try {
    const world = setup.simulation.world;
    const both = world.spawn({
      transform: {},
      model: { asset: "mesh.char-windup-toy" },
      mesh: { shape: "box" },
    });
    const card = world.spawn({ transform: {}, mesh: { shape: "box" }, paperCutout: {} });
    for (let i = 0; i < 5; i++) setup.run();
    assert(setup.sync.models.slotOf(both.id) !== undefined, "model wins");
    assertEquals(setup.sync.slotOf(both.id), undefined);
    assertEquals(setup.sync.slotOf(card.id), undefined, "paperCutout wins over mesh");
    const warnings = logs.records.filter((record) => record.code === "TAE2015");
    assertEquals(warnings.length, 2);
  } finally {
    logs.dispose();
  }
});

Deno.test("despawning a model slot releases its handle, instance and hulls", async () => {
  const setup = await modelSyncSetup();
  const world = setup.simulation.world;
  const toy = world.spawn({
    transform: {},
    model: { asset: "mesh.char-windup-toy" },
    readability: { role: "player" },
  });
  setup.run();
  await setup.settle();
  setup.run();
  assertEquals(setup.sync.hulls.count, 3, "one hull per primitive");
  world.despawn(toy);
  setup.run();
  assertEquals(setup.sync.models.slots.length, 0);
  assertEquals(setup.sync.hulls.count, 0);
});
