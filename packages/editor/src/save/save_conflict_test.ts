/**
 * Saving with revision checks (M08 §12.2, §12.3, exit criterion "stale revision shows a diff and
 * offers merge or overwrite"): the document is changed behind the editor, the save opens the
 * conflict dialog model with both diffs, and the merge, per-conflict, overwrite and cancel paths
 * write what they promise.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import type { World } from "@toyart/core";
import type { LevelDocument } from "@toyart/world";
import { renamedLevel, renameLevel } from "../levels/level_management.ts";
import { resetWorkingDocument, workingDocument } from "../session/working_document.ts";
import { contentTools } from "./content_tools.ts";
import { createDraftStore } from "./drafts.ts";
import { fakeHost, fakeSession, simpleDocumentTools } from "./fake_tools.ts";
import { createMemoryDocuments } from "./memory_documents.ts";
import { createSaveController } from "./save_controller.ts";
import { entityOf, loadTestLevel, testLevel, testWorld } from "./test_world.ts";

const ID = "level.test-yard";

/** Replaces every Entity of `world` by the entries of `document` (the Edit State load). */
function reload(world: World, document: LevelDocument): void {
  for (const entity of [...world.entities]) world.despawn(entity);
  world.flush();
  loadTestLevel(world, document);
}

/** An editor on a two-crate Level stored at revision r1, with crate-1 moved to x = 5. */
async function editedYard() {
  const world = testWorld();
  const level = JSON.parse(formatDocument(testLevel(world, [
    { id: "crate-1", transform: { position: { x: 1, y: 0, z: 0 } } },
    { id: "crate-2", transform: { position: { x: 2, y: 0, z: 0 } } },
  ]))) as LevelDocument;
  loadTestLevel(world, level);
  const documents = createMemoryDocuments({ [ID]: formatDocument(level) });
  const session = fakeSession(world, level);
  const host = fakeHost(world, { loadEditState: (document) => reload(world, document) });
  const storage = new Map<string, string>();
  const drafts = createDraftStore("test-project", {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => void storage.set(key, value),
    removeItem: (key) => void storage.delete(key),
  });
  const controller = createSaveController({
    host,
    session,
    tools: simpleDocumentTools,
    documents,
    drafts,
  });
  controller.track({ id: ID, revision: (await documents.get(ID))!.revision });
  world.add(entityOf(world, "crate-1"), "transform", { position: { x: 5, y: 0, z: 0 } });
  world.flush();
  return { world, level, documents, session, controller, drafts };
}

/** `level` with crate `id` at x. */
function withCrateAt(level: LevelDocument, id: string, x: number): string {
  const document: LevelDocument = {
    ...level,
    entities: level.entities.map((entry) =>
      entry.id === id ? { ...entry, transform: { position: { x, y: 0, z: 0 } } } : entry
    ),
  };
  return formatDocument(document);
}

/** The x of crate `id` in the stored document. */
async function storedX(documents: ReturnType<typeof createMemoryDocuments>, id: string) {
  const stored = JSON.parse((await documents.get(ID))!.text) as LevelDocument;
  const entry = stored.entities.find((candidate) => candidate.id === id)!;
  return (entry.transform as { position: { x: number } }).position.x;
}

Deno.test("save without a conflict writes, marks saved, deletes the Draft and toasts", async () => {
  const { documents, session, controller, drafts } = await editedYard();
  drafts.write({ id: ID, baseRevision: "r1", savedAt: 1, text: "{}" });
  const result = await controller.save();
  assertEquals(result.kind, "saved");
  assertEquals(await storedX(documents, "crate-1"), 5);
  assertEquals(session.saves, 1);
  assertEquals(drafts.read(ID), null);
  assertEquals(controller.target.value?.revision, (await documents.get(ID))!.revision);
  assertEquals(controller.toasts.value.at(-1), `Saved ${ID}`);
  assertEquals((await controller.save()).kind, "saved", "the next save uses the new revision");
});

Deno.test("a stale revision opens the conflict dialog with both diffs; merge combines them", async () => {
  const { world, level, documents, session, controller } = await editedYard();
  documents.writeBehind(ID, withCrateAt(level, "crate-2", 9));
  const result = await controller.save();
  assertEquals(result.kind, "conflict");
  assertEquals(result.kind === "conflict" && result.code, "TAE9602");
  const model = controller.conflict.value!;
  assertEquals(model.theirChanges.map((group) => group.id), ["crate-2"]);
  assertEquals(model.ourChanges.map((group) => group.id), ["crate-1"]);
  assertEquals(model.merge.conflicts.length, 0);

  assertEquals((await controller.merge()).kind, "saved");
  assertEquals(await storedX(documents, "crate-1"), 5);
  assertEquals(await storedX(documents, "crate-2"), 9);
  assertEquals(entityOf(world, "crate-2").transform!.position.x, 9, "merged Edit State loaded");
  assertEquals(controller.conflict.value, null);
  assertEquals(session.history.length, 1, "the merge load is one command");
  session.undo();
  assertEquals(entityOf(world, "crate-2").transform!.position.x, 2, "undo restores the World");
});

Deno.test("the same path changed on both sides is a conflict resolved per choice", async () => {
  const { documents, level, controller } = await editedYard();
  documents.writeBehind(ID, withCrateAt(level, "crate-1", 7));
  await controller.save();
  const model = controller.conflict.value!;
  assertEquals(model.merge.conflicts.length, 1);
  assertEquals(model.merge.conflicts[0].id, "crate-1");
  assertEquals((await controller.merge(new Map([[0, "theirs"]]))).kind, "saved");
  assertEquals(await storedX(documents, "crate-1"), 7);
});

Deno.test("overwrite writes ours at the current revision", async () => {
  const { documents, level, controller } = await editedYard();
  documents.writeBehind(ID, withCrateAt(level, "crate-2", 9));
  await controller.save();
  assertEquals((await controller.overwrite()).kind, "saved");
  assertEquals(await storedX(documents, "crate-1"), 5);
  assertEquals(await storedX(documents, "crate-2"), 2);
});

Deno.test("cancel closes the dialog, writes nothing and keeps the Level dirty", async () => {
  const { documents, level, session, controller } = await editedYard();
  documents.writeBehind(ID, withCrateAt(level, "crate-2", 9));
  await controller.save();
  const writes = documents.writes;
  controller.cancel();
  assertEquals(controller.conflict.value, null);
  assertEquals(documents.writes, writes);
  assertEquals(session.saves, 0);
});

Deno.test("saving without a Game server reports TAE9606 and writes nothing", async () => {
  const world = testWorld();
  const level = testLevel(world, []);
  const controller = createSaveController({
    host: fakeHost(world),
    session: fakeSession(world, level),
    tools: simpleDocumentTools,
    documents: null,
    drafts: createDraftStore("p", null),
  });
  controller.track({ id: ID, revision: "r1" });
  const result = await controller.save();
  assertEquals(result.kind, "unavailable");
  assert(controller.toasts.value[0].startsWith("TAE9606"));
});

Deno.test("after a Merge the working settings follow the merged document; the next save keeps theirs", async () => {
  const world = testWorld();
  const level = JSON.parse(formatDocument(testLevel(world, [
    { id: "crate-1", transform: { position: { x: 1, y: 0, z: 0 } } },
    { id: "crate-2", transform: { position: { x: 2, y: 0, z: 0 } } },
  ], { settings: { killPlaneY: -5 } }))) as LevelDocument;
  loadTestLevel(world, level);
  resetWorkingDocument(world, level);
  const documents = createMemoryDocuments({ [ID]: formatDocument(level) });
  const session = fakeSession(world, level);
  const host = fakeHost(world, { loadEditState: (document) => reload(world, document) });
  const controller = createSaveController({
    host,
    session,
    tools: contentTools(),
    documents,
    drafts: createDraftStore("p", null),
    entryOrder: () => workingDocument(world).order,
    settings: () => workingDocument(world).settings,
  });
  controller.track({ id: ID, revision: (await documents.get(ID))!.revision });
  documents.writeBehind(
    ID,
    formatDocument({ ...level, settings: { killPlaneY: -20 } } as LevelDocument),
  );
  world.add(entityOf(world, "crate-1"), "transform", { position: { x: 5, y: 0, z: 0 } });
  world.flush();
  assertEquals((await controller.save()).kind, "conflict");
  assertEquals((await controller.merge()).kind, "saved");
  assertEquals(workingDocument(world).settings, { killPlaneY: -20 });

  world.add(entityOf(world, "crate-2"), "transform", { position: { x: 3, y: 0, z: 0 } });
  world.flush();
  assertEquals((await controller.save()).kind, "saved");
  const stored = JSON.parse((await documents.get(ID))!.text) as LevelDocument;
  assertEquals(stored.settings, { killPlaneY: -20 }, "their setting survives the next save");
  assertEquals(await storedX(documents, "crate-2"), 3);

  session.undo(); // the merge command
  assertEquals(workingDocument(world).settings, { killPlaneY: -5 }, "undo restores ours");
});

Deno.test("after renaming the open Level, saves write the new id and name", async () => {
  const { documents, controller } = await editedYard();
  const open = controller.currentText()!;
  const outcome = await renameLevel(documents, {
    id: ID,
    revision: (await documents.get(ID))!.revision,
    text: open.text,
    newName: "garden",
  });
  assert(outcome.ok);
  controller.moved(renamedLevel(open.document, "garden"), outcome.revision);
  assertEquals(controller.target.value, { id: "level.garden", revision: outcome.revision });
  assertEquals((await controller.save()).kind, "saved");
  const stored = JSON.parse((await documents.get("level.garden"))!.text) as LevelDocument;
  assertEquals([stored.id, stored.name], ["level.garden", "garden"]);
});
