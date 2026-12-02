/**
 * The conflict dialog model's pure parts: change grouping, merge paths and per-conflict choices.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { LevelDocument } from "@toyart/world";
import type { ConflictModel } from "./conflict.ts";
import { groupChanges, pathSegments, resolveMerge } from "./conflict.ts";

Deno.test("groupChanges puts envelope changes first, then entries in first-seen order", () => {
  const groups = groupChanges([
    { kind: "entryAdded", id: "b" },
    { kind: "valueChanged", id: null, path: "settings.killPlaneY", before: 1, after: 2 },
    { kind: "entryRemoved", id: "a" },
    { kind: "entryMoved", id: "b", from: 0, to: 1 },
  ]);
  assertEquals(groups.map((group) => [group.id, group.changes.length]), [
    [null, 1],
    ["b", 2],
    ["a", 1],
  ]);
});

Deno.test("pathSegments splits dots and list indexes", () => {
  assertEquals(pathSegments("transform.position.x"), ["transform", "position", "x"]);
  assertEquals(pathSegments("collider.shape.parts[2].position"), [
    "collider",
    "shape",
    "parts",
    2,
    "position",
  ]);
});

Deno.test("resolveMerge writes theirs only where chosen; undefined removes the key", () => {
  const merged = {
    type: "level",
    formatVersion: 4,
    id: "level.a",
    name: "a",
    componentVersions: {},
    settings: { killPlaneY: -5 },
    entities: [{
      id: "crate",
      transform: { position: { x: 1, y: 0, z: 0 } },
      name: { value: "c" },
    }],
  } as unknown as LevelDocument;
  const model = {
    merge: {
      merged,
      conflicts: [
        { id: "crate", path: "transform.position.x", ours: 1, theirs: 7 },
        { id: null, path: "settings.killPlaneY", ours: -5, theirs: -9 },
        { id: "crate", path: "name", ours: { value: "c" }, theirs: undefined },
      ],
    },
  } as unknown as ConflictModel;
  const resolved = resolveMerge(model, new Map([[0, "theirs"], [2, "theirs"]]));
  assertEquals(resolved.entities[0], {
    id: "crate",
    transform: { position: { x: 7, y: 0, z: 0 } },
  });
  assertEquals(resolved.settings as unknown, { killPlaneY: -5 });
  assertEquals((merged.entities[0].transform as { position: { x: number } }).position.x, 1);
});

/** A merged document of entries `ids` (each with a name) and its conflict model. */
function wholeEntryModel(
  mergedIds: readonly string[],
  theirIds: readonly string[],
  conflict: { readonly id: string; readonly ours: unknown; readonly theirs: unknown },
): ConflictModel {
  const level = (ids: readonly string[]) =>
    ({
      type: "level",
      formatVersion: 4,
      id: "level.a",
      name: "a",
      componentVersions: {},
      entities: ids.map((id) => ({ id, name: { value: id } })),
    }) as unknown as LevelDocument;
  return {
    theirs: level(theirIds),
    merge: { merged: level(mergedIds), conflicts: [{ ...conflict, path: "" }] },
  } as unknown as ConflictModel;
}

Deno.test("take theirs on a whole entry they removed drops it (no undefined entry)", () => {
  const model = wholeEntryModel(["a", "crate-1", "b"], ["a", "b"], {
    id: "crate-1",
    ours: { id: "crate-1", name: { value: "mine" } },
    theirs: undefined,
  });
  const resolved = resolveMerge(model, new Map([[0, "theirs"]]));
  assertEquals(resolved.entities.map((entry) => entry.id), ["a", "b"]);
  assertEquals(resolveMerge(model, new Map()).entities.length, 3, "keep mine keeps it");
});

Deno.test("take theirs on a whole entry we removed brings their entry back in their place", () => {
  const theirEntry = { id: "crate-1", name: { value: "theirs" } };
  const model = wholeEntryModel(["a", "b"], ["a", "crate-1", "b"], {
    id: "crate-1",
    ours: undefined,
    theirs: theirEntry,
  });
  const resolved = resolveMerge(model, new Map([[0, "theirs"]]));
  assertEquals(resolved.entities.map((entry) => entry.id), ["a", "crate-1", "b"]);
  assertEquals(resolved.entities[1] as unknown, theirEntry);
  const first = wholeEntryModel(["a"], ["crate-1", "a"], {
    id: "crate-1",
    ours: undefined,
    theirs: theirEntry,
  });
  assertEquals(
    resolveMerge(first, new Map([[0, "theirs"]])).entities.map((entry) => entry.id),
    ["crate-1", "a"],
  );
});
