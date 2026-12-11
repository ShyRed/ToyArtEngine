/**
 * Prefab editing flows (M08 §11): create from selection (one root, several roots), isolation
 * documents and exact close, variants, and apply/revert of overrides.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { definePlugin } from "@toyart/core";
import {
  type EntityDocument,
  type LevelDocument,
  type PrefabDocument,
  PrefabInstance,
} from "@toyart/world";
import { formatDocument } from "@toyart/assets";
import { createMemoryDocuments } from "../save/memory_documents.ts";
import { loadTestLevel, testLevel, testWorld } from "../save/test_world.ts";
import { createPrefabFromSelection, liveEntity, selectionRoots } from "./create_prefab.ts";
import { fakeCommandFactories, fakePrefabTools } from "./fake_commands.ts";
import {
  closePrefabIsolation,
  createVariant,
  isolationLevel,
  openPrefabIsolation,
  variantDocument,
} from "./prefab_isolation.ts";
import {
  applyOverrides,
  overridesAt,
  prefabFieldValue,
  revertFieldCommand,
  revertInstanceCommand,
  withoutPlacement,
} from "./prefab_overrides_flow.ts";

const plugin = definePlugin({ name: "prefabTest", components: [PrefabInstance] });

/** A World with two crates and a lid parented to crate-1. */
function yard() {
  const world = testWorld([plugin]);
  loadTestLevel(
    world,
    testLevel(world, [
      { id: "crate-1", transform: { position: { x: 0, y: 0, z: 0 } } },
      { id: "crate-2", transform: { position: { x: 4, y: 0, z: 2 } } },
    ]),
  );
  return world;
}

const uidsOf = (world: ReturnType<typeof testWorld>) =>
  world.entities.map((entity) => entity.uid?.value).filter((uid) => uid !== undefined).sort();

Deno.test("selectionRoots drops Entities whose ancestor is selected", () => {
  const world = yard();
  const factories = fakeCommandFactories();
  factories.reparentCommand("crate-2", "crate-1").do(world);
  assertEquals(selectionRoots(world, ["crate-2", "crate-1"]), ["crate-1"]);
  assertEquals(selectionRoots(world, ["crate-2", "ghost"]), ["crate-2"]);
});

Deno.test("one selected root becomes the Prefab and is replaced by one instance", async () => {
  const world = yard();
  const documents = createMemoryDocuments();
  const tools = { ...fakeCommandFactories(), ...fakePrefabTools() };
  const outcome = await createPrefabFromSelection({
    world,
    selection: ["crate-2"],
    name: "big-crate",
    tools,
    documents,
  });
  assert(outcome.ok);
  assertEquals(outcome.prefabId, "prefab.big-crate");
  assertEquals(outcome.command.label, "Create Prefab big-crate");
  assert((await documents.get("prefab.big-crate")) !== null, "the Prefab is written first");
  assertEquals(
    uidsOf(world),
    ["crate-1", "crate-2"],
    "the World is unchanged until the command runs",
  );
  outcome.command.do(world);
  assertEquals(uidsOf(world), ["big-crate-1", "crate-1"]);
  const instance = liveEntity(world, outcome.instanceUid)!;
  assertEquals(instance.prefabInstance?.prefab, "prefab.big-crate");
  assertEquals(instance.transform?.position, { x: 4, y: 0, z: 2 });
  outcome.command.undo(world);
  assertEquals(uidsOf(world), ["crate-1", "crate-2"]);
});

Deno.test("several roots are grouped under a new root at their centre", async () => {
  const world = yard();
  const tools = { ...fakeCommandFactories(), ...fakePrefabTools() };
  const outcome = await createPrefabFromSelection({
    world,
    selection: ["crate-1", "crate-2"],
    name: "pair",
    tools,
    documents: createMemoryDocuments(),
  });
  assert(outcome.ok);
  assertEquals(outcome.document.entities.map((entry) => entry.id), ["root", "crate-1", "crate-2"]);
  assertEquals(uidsOf(world), ["crate-1", "crate-2"], "the temporary group is gone");
  outcome.command.do(world);
  assertEquals(liveEntity(world, outcome.instanceUid)!.transform?.position, { x: 2, y: 0, z: 1 });
});

Deno.test("an existing Prefab name or an invalid name is refused", async () => {
  const world = yard();
  const tools = { ...fakeCommandFactories(), ...fakePrefabTools() };
  const documents = createMemoryDocuments({ "prefab.crate": "{}\n" });
  const taken = await createPrefabFromSelection({
    world,
    selection: ["crate-1"],
    name: "crate",
    tools,
    documents,
  });
  assertEquals(taken.ok, false);
  const invalid = await createPrefabFromSelection({
    world,
    selection: ["crate-1"],
    name: "Crate",
    tools,
    documents,
  });
  assertEquals(invalid.ok, false);
});

const lampPrefab: PrefabDocument = {
  type: "prefab",
  formatVersion: 1,
  id: "prefab.lamp",
  componentVersions: { transform: 1, parent: 1 },
  entities: [
    { id: "root", transform: { position: { x: 0, y: 0, z: 0 } } },
    { id: "bulb", parent: { entity: "root" }, transform: { position: { x: 0, y: 1, z: 0 } } },
  ] as unknown as EntityDocument[],
};

Deno.test("isolationLevel expands a Prefab into plain entries with its root renamed", () => {
  const level = isolationLevel(lampPrefab, {
    settings: { perspective: "sideScroller", style: "storybook" },
  } as LevelDocument);
  assertEquals(level.entities.map((entry) => entry.id), ["lamp", "bulb"]);
  assertEquals((level.entities[1] as Record<string, unknown>).parent, { entity: "lamp" });
  assertEquals(level.settings, { perspective: "sideScroller", style: "storybook" });
  const variant = isolationLevel(variantDocument("prefab.lamp", "lamp-red"), null);
  assertEquals(variant.entities, [{ id: "lamp-red", $prefab: "prefab.lamp-red" }] as never);
});

Deno.test("isolation opens from the Prefab document and close restores the Level exactly", async () => {
  const world = yard();
  const documents = createMemoryDocuments({ "prefab.lamp": formatDocument(lampPrefab) });
  const loaded: LevelDocument[] = [];
  const isolation = await openPrefabIsolation({
    host: { world, loadEditState: (document) => void loaded.push(document) },
    documents,
    prefabId: "prefab.lamp",
    level: null,
  });
  assertEquals(loaded[0].entities.map((entry) => entry.id), ["lamp", "bulb"]);
  assertEquals(isolation!.rootUid, "lamp");
  for (const entity of [...world.entities]) world.despawn(entity);
  world.flush();
  closePrefabIsolation(isolation!, {
    world,
    loadEditState: (document) => void loaded.push(document),
  });
  assertEquals(uidsOf(world), ["crate-1", "crate-2"]);
});

Deno.test("Create variant writes a Prefab with base and no entries", async () => {
  const documents = createMemoryDocuments();
  assertEquals((await createVariant(documents, "prefab.lamp", "lamp-red")).ok, true);
  const stored = JSON.parse((await documents.get("prefab.lamp-red"))!.text) as PrefabDocument;
  assertEquals([stored.base, stored.entities.length], ["prefab.lamp", 0]);
});

Deno.test("per-field override patches and placement stay out of apply", () => {
  const overrides = {
    id: "lamp-1",
    transform: { position: { x: 3, y: 0, z: 0 } },
    name: { value: "Desk lamp" },
    $overrides: { bulb: { mesh: { color: "yellow", size: { x: 2, y: 2, z: 2 } } } },
  } as unknown as EntityDocument;
  assertEquals(withoutPlacement(overrides).transform, undefined);
  assertEquals(overridesAt(overrides, "bulb", "mesh", "color"), {
    id: "lamp-1",
    $overrides: { bulb: { mesh: { color: "yellow" } } },
  } as unknown as EntityDocument);
  assertEquals(overridesAt(overrides, "", "name", "value"), {
    id: "lamp-1",
    name: { value: "Desk lamp" },
  } as unknown as EntityDocument);
});

Deno.test("apply writes the Prefab; revert respawns the instance; field revert reads variants", async () => {
  const world = yard();
  const factories = fakeCommandFactories();
  factories.spawnEntitiesCommand([
    { id: "lamp-1", $prefab: "prefab.lamp-red", transform: { position: { x: 5, y: 0, z: 0 } } },
  ] as unknown as EntityDocument[]).do(world);
  const red = {
    ...variantDocument("prefab.lamp", "lamp-red"),
    entities: [{ id: "bulb", mesh: { color: "red" } }],
  } as unknown as PrefabDocument;
  const documents = createMemoryDocuments({
    "prefab.lamp": formatDocument(lampPrefab),
    "prefab.lamp-red": formatDocument(red),
  });
  const tools = fakePrefabTools({
    id: "lamp-1",
    transform: { position: { x: 5, y: 0, z: 0 } },
    name: { value: "Red lamp" },
  } as unknown as EntityDocument);
  const applied = await applyOverrides({ world, instanceUid: "lamp-1", tools, documents });
  assert(applied.ok);
  const stored = JSON.parse((await documents.get("prefab.lamp-red"))!.text) as PrefabDocument;
  assertEquals((stored.entities[0] as Record<string, unknown>).name, { value: "Red lamp" });
  assertEquals((stored.entities[0] as Record<string, unknown>).transform, undefined);

  assertEquals(
    await prefabFieldValue(documents, "prefab.lamp-red", "bulb", "transform", "position.y"),
    1,
  );
  const field = await revertFieldCommand({
    world,
    instanceUid: "lamp-1",
    childPath: "bulb",
    component: "transform",
    path: "position.y",
    documents,
    tools: factories,
  });
  assert(field !== null);
  assertEquals(factories.fieldSets, [["lamp-1/bulb", "transform", "position.y", 1]]);

  const revert = revertInstanceCommand(world, "lamp-1", factories)!;
  assertEquals(
    revert.label,
    "Revert lamp-red Overrides",
    "named after the Prefab, not a Stable ID",
  );
  revert.do(world);
  assertEquals(liveEntity(world, "lamp-1")!.transform?.position, { x: 5, y: 0, z: 0 });
  assertEquals(revertInstanceCommand(world, "crate-1", factories), null);
});
