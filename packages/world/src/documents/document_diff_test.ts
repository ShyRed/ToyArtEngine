import { assertEquals } from "@std/assert";
import type { LevelDocument } from "../level/level_document.ts";
import { diffDocuments } from "./document_diff.ts";

/** A small Level with these entries and settings. */
function level(
  entities: readonly Record<string, unknown>[],
  settings: Record<string, unknown> = {},
): LevelDocument {
  return {
    type: "level",
    formatVersion: 3,
    id: "level.diff",
    name: "diff",
    settings,
    componentVersions: { mesh: 1, transform: 1 },
    entities,
  } as unknown as LevelDocument;
}

Deno.test("no change, no diff", () => {
  const document = level([{ id: "a", mesh: { color: "ink" } }]);
  assertEquals(diffDocuments(document, structuredClone(document)), []);
});

Deno.test("added, removed, moved entries and changed values by id and path", () => {
  const before = level(
    [
      { id: "a", mesh: { color: "ink" } },
      { id: "b", transform: {} },
      { id: "c", transform: {} },
      { id: "gone", transform: {} },
    ],
    { perspective: "full3d" },
  );
  const after = level(
    [
      { id: "c", transform: {} },
      { id: "a", mesh: { color: "hazard", shape: "box" } },
      { id: "b", transform: { position: { x: 1, y: 0, z: 0 } } },
      { id: "new", transform: {} },
    ],
    { perspective: "topDown", killPlaneY: -4 },
  );
  assertEquals(diffDocuments(before, after), [
    {
      kind: "valueChanged",
      id: null,
      path: "settings.perspective",
      before: "full3d",
      after: "topDown",
    },
    { kind: "valueChanged", id: null, path: "settings.killPlaneY", before: undefined, after: -4 },
    { kind: "entryRemoved", id: "gone" },
    { kind: "entryAdded", id: "new" },
    { kind: "entryMoved", id: "c", from: 2, to: 0 },
    { kind: "valueChanged", id: "a", path: "mesh.color", before: "ink", after: "hazard" },
    { kind: "valueChanged", id: "a", path: "mesh.shape", before: undefined, after: "box" },
    { kind: "valueChanged", id: "b", path: "transform", before: {}, after: undefined },
    {
      kind: "valueChanged",
      id: "b",
      path: "transform.position.x",
      before: undefined,
      after: 1,
    },
    {
      kind: "valueChanged",
      id: "b",
      path: "transform.position.y",
      before: undefined,
      after: 0,
    },
    {
      kind: "valueChanged",
      id: "b",
      path: "transform.position.z",
      before: undefined,
      after: 0,
    },
  ]);
});

Deno.test("arrays compare whole; key order does not matter", () => {
  const before = level([{ id: "a", mesh: { color: "ink", shape: "box" } }]);
  const after = level([{ id: "a", mesh: { shape: "box", color: "ink" } }]);
  assertEquals(diffDocuments(before, after), []);
  const withList = { ...before, retiredIds: ["x"] } as LevelDocument;
  const longer = { ...before, retiredIds: ["x", "y"] } as LevelDocument;
  assertEquals(diffDocuments(withList, longer), [
    { kind: "valueChanged", id: null, path: "retiredIds", before: ["x"], after: ["x", "y"] },
  ]);
});
