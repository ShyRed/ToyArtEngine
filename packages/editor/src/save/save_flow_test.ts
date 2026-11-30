/**
 * The save flow (M08 §12.2): unchanged Edit State saves byte-identically, edits save their diff,
 * the working entry order is kept, revisions are checked, errors never throw.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { definePlugin } from "@toyart/core";
import { type LevelDocument, Persistence } from "@toyart/world";
import { createMemoryDocuments } from "./memory_documents.ts";
import { applyEntryOrder, levelSaveText, writeDocument } from "./save_flow.ts";
import { entityOf, loadTestLevel, testLevel, testWorld } from "./test_world.ts";

/** A World loaded from a two-crate Level, plus that Level. */
function yard() {
  const world = testWorld();
  const level = JSON.parse(formatDocument(testLevel(world, [
    { id: "crate-1", transform: { position: { x: 1, y: 0, z: 0 } } },
    { id: "crate-2", transform: { position: { x: 2, y: 0, z: 0 } } },
  ]))) as LevelDocument;
  loadTestLevel(world, level);
  return { world, level };
}

Deno.test("an unchanged Edit State saves byte-identically", () => {
  const { world, level } = yard();
  assertEquals(levelSaveText(world, level).text, formatDocument(level));
});

Deno.test("a moved Entity saves its new position; a despawned one retires its id", () => {
  const { world, level } = yard();
  world.add(entityOf(world, "crate-1"), "transform", { position: { x: 5, y: 0, z: 0 } });
  world.despawn(entityOf(world, "crate-2"));
  world.flush();
  const { document } = levelSaveText(world, level);
  assertEquals(document.entities.map((entry) => entry.id), ["crate-1"]);
  assertEquals(document.entities[0].transform, { position: { x: 5, y: 0, z: 0 } });
  assertEquals(document.retiredIds, ["crate-2"]);
});

Deno.test("the working entry order is applied to the saved entries", () => {
  const { world, level } = yard();
  const { document } = levelSaveText(world, level, ["crate-2"]);
  assertEquals(document.entities.map((entry) => entry.id), ["crate-2", "crate-1"]);
});

Deno.test("applyEntryOrder ignores unknown ids and keeps the document when nothing moves", () => {
  const { level } = yard();
  assert(applyEntryOrder(level, ["crate-1", "ghost"]) === level);
  assert(applyEntryOrder(level, undefined) === level);
});

Deno.test("writeDocument: saved, stale revision conflict, and a thrown error as failed", async () => {
  const documents = createMemoryDocuments({ "level.test-yard": "{}\n" });
  const first = await documents.get("level.test-yard");
  const saved = await writeDocument({
    documents,
    id: "level.test-yard",
    text: "{ }\n",
    revision: first!.revision,
  });
  assertEquals(saved.kind, "saved");
  assertEquals(saved.kind === "saved" && saved.message, "Saved level.test-yard");

  const stale = await writeDocument({
    documents,
    id: "level.test-yard",
    text: "{}\n",
    revision: first!.revision,
  });
  assertEquals(stale.kind, "conflict");
  assertEquals(stale.kind === "conflict" && stale.code, "TAE9602");

  documents.failNext = new Error("TAE8002 network down");
  const failed = await writeDocument({ documents, id: "level.x", text: "{}\n", revision: null });
  assertEquals(failed.kind, "failed");
  assert(failed.kind === "failed" && failed.message.startsWith("TAE9603"));
});

Deno.test("a new Level saves with revision null and cannot overwrite an existing one", async () => {
  const documents = createMemoryDocuments({ "level.taken": "{}\n" });
  assertEquals(
    (await writeDocument({ documents, id: "level.fresh", text: "{}\n", revision: null })).kind,
    "saved",
  );
  assertEquals(
    (await writeDocument({ documents, id: "level.taken", text: "{}\n", revision: null })).kind,
    "conflict",
  );
});

Deno.test("an editorOnly entry that was not spawned survives a save (not retired)", () => {
  const world = testWorld([definePlugin({ name: "persistenceTest", components: [Persistence] })]);
  const level = JSON.parse(formatDocument(testLevel(world, [
    { id: "crate-1", transform: { position: { x: 1, y: 0, z: 0 } } },
    { id: "note", transform: {}, persistence: { editorOnly: true } },
  ] as never, { componentVersions: { transform: 1, persistence: 1 } }))) as LevelDocument;
  loadTestLevel(world, level); // a runtime-style load: the note is not spawned
  world.add(entityOf(world, "crate-1"), "transform", { position: { x: 4, y: 0, z: 0 } });
  world.flush();
  const { document } = levelSaveText(world, level);
  assertEquals(document.entities.map((entry) => entry.id), ["crate-1", "note"]);
  assertEquals(document.retiredIds, undefined);
});
