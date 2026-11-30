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
    formatVersion: 2,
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
