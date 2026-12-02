import { assertEquals } from "@std/assert";
import { formatDocument, loadDocument } from "@toyart/assets";
import type { LevelDocument } from "../level/level_document.ts";
import { levelFormat } from "../level/level_format.ts";
import { mergeDocuments } from "./merge_documents.ts";

/** A small Level with these entries and settings. */
function level(
  entities: readonly Record<string, unknown>[],
  extra: Record<string, unknown> = {},
): LevelDocument {
  return {
    type: "level",
    formatVersion: 4,
    id: "level.merge",
    name: "merge",
    componentVersions: { mesh: 1, transform: 1 },
    entities,
    ...extra,
  } as unknown as LevelDocument;
}

const base = level([
  { id: "a", mesh: { color: "ink", shape: "box" }, transform: {} },
  { id: "b", transform: {} },
  { id: "c", transform: {} },
], { settings: { perspective: "full3d" } });

Deno.test("non-overlapping changes combine; order is theirs, then our additions", () => {
  const ours = level([
    { id: "a", mesh: { color: "hazard", shape: "box" }, transform: {} },
    { id: "b", transform: {} },
    { id: "c", transform: {} },
    { id: "ours-new", transform: {} },
  ], { settings: { perspective: "full3d", killPlaneY: -3 } });
  const theirs = level([
    { id: "c", transform: {} },
    { id: "a", mesh: { color: "ink", shape: "sphere" }, transform: {} },
    { id: "theirs-new", transform: {} },
  ], { settings: { perspective: "topDown" }, retiredIds: ["b"] });
  const { merged, conflicts } = mergeDocuments(base, ours, theirs);
  assertEquals(conflicts, []);
  assertEquals(merged.entities.map((entry) => entry.id), ["c", "a", "theirs-new", "ours-new"]);
  assertEquals(merged.entities[1], {
    id: "a",
    mesh: { color: "hazard", shape: "sphere" },
    transform: {},
  } as never);
  assertEquals(merged.settings, { perspective: "topDown", killPlaneY: -3 });
  assertEquals(merged.retiredIds, ["b"]);
  // The result is a valid Level.
  formatDocument(loadDocument(levelFormat, merged, { registry: null }));
});

Deno.test("the same path changed differently is a conflict; merged keeps ours", () => {
  const ours = level([
    { id: "a", mesh: { color: "hazard", shape: "box" }, transform: {} },
    { id: "b", transform: { position: { x: 1, y: 0, z: 0 } } },
  ], { settings: { perspective: "full3d" } });
  const theirs = level([
    { id: "a", mesh: { color: "felt-grass", shape: "box" }, transform: {} },
    { id: "c", transform: { position: { x: 5, y: 0, z: 0 } } },
  ], { settings: { perspective: "full3d" } });
  const { merged, conflicts } = mergeDocuments(base, ours, theirs);
  assertEquals(conflicts, [
    { id: "a", path: "mesh.color", ours: "hazard", theirs: "felt-grass" },
    { id: "c", path: "", ours: undefined, theirs: theirs.entities[1] },
    { id: "b", path: "", ours: ours.entities[1], theirs: undefined },
  ]);
  assertEquals(merged.entities.map((entry) => entry.id), ["a", "b"]);
  const first = merged.entities[0] as unknown as Record<string, unknown>;
  assertEquals(first.mesh, { color: "hazard", shape: "box" });
});

Deno.test("componentVersions is the union with the higher version", () => {
  const ours = { ...base, componentVersions: { mesh: 2, transform: 1 } } as LevelDocument;
  const theirs = { ...base, componentVersions: { mesh: 1, camera: 1 } } as LevelDocument;
  const { merged } = mergeDocuments(base, ours, theirs);
  assertEquals(merged.componentVersions, { camera: 1, mesh: 2, transform: 1 });
});
