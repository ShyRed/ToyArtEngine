/**
 * Level resolution (WLD-01, WLD-03, M04 §6.1, §6.5): Prefab expansions are inserted in place (root,
 * then children in Prefab order, depth first) with Stable IDs `<id>/<path>`; references into
 * instances resolve; problems of expanded entries name their Prefab
 * (`entities[0]<prefab.toy-crate#lid>.mesh.size.x`); a Level's expansion limit is TAE7409.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { DEFAULT_DOCUMENT_LIMITS, loadDocument } from "@toyart/assets";
import { createGame, isToyArtError, ToyArtError } from "@toyart/engine";
import type { PrefabDocument } from "../prefabs/prefab_document.ts";
import type { PrefabSource } from "../prefabs/resolve_prefab.ts";
import { prefabFixtures } from "../test_support.ts";
import { worldErrors } from "../world_errors.ts";
import { levelFormat } from "./level_format.ts";
import { yardLevel } from "./level_test_support.ts";
import { resolveLevel } from "./resolve_level.ts";

const registry = createGame({ headless: true }).world.registry;
const documents = new Map((await prefabFixtures()).map((d) => [String(d.id), d]));
const prefabs: PrefabSource = {
  document: (id) =>
    (documents.get(id) as PrefabDocument | undefined) ??
      worldErrors.unknownPrefab({ prefab: id, candidates: [] }),
};

/** A loaded Level (structure checked; Component data left to resolution when `checkData` is false). */
function level(overrides: Record<string, unknown>, checkData = true) {
  return loadDocument(levelFormat, yardLevel(overrides), { registry: checkData ? registry : null });
}

Deno.test("expansions are inserted in place, root then children depth first", () => {
  const { level: resolved, failedPrefabs, setAside } = resolveLevel(level({}), {
    registry,
    prefabs,
    levelScripts: null,
  });
  assertEquals(resolved.entries.map((entry) => entry.uid), [
    "floor",
    "player",
    "camera",
    "crate-1",
    "crate-1/lid",
    "stack",
    "stack/bottom",
    "stack/bottom/lid",
    "stack/middle",
    "stack/middle/lid",
    "stack/top",
    "stack/top/lid",
    "spawn-door",
  ]);
  assertEquals(resolved.entries[4].source, "entities[3]<prefab.toy-crate#lid>");
  assertEquals(resolved.entries[4].prefabInstance, { prefab: "prefab.toy-crate", path: "lid" });
  assertEquals((resolved.entries[4].data.parent as Record<string, unknown>).entity, "crate-1");
  assertEquals((resolved.entries[8].data.parent as Record<string, unknown>).entity, "stack/bottom");
  assertEquals(resolved.scriptName, null);
  assertEquals([failedPrefabs, setAside], [[], []]);
});

Deno.test("problems of expanded entries name the Prefab and child path", () => {
  const document = level({
    entities: [{
      id: "crate-1",
      $prefab: "prefab.toy-crate",
      $overrides: { lid: { mesh: { size: { x: "big" } } } },
    }],
    componentVersions: { mesh: 1 },
  }, false);
  const error = assertThrows(
    () => resolveLevel(document, { registry, prefabs, levelScripts: null }),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE1003"));
  assertEquals(error.problems[0].path, "entities[0]<prefab.toy-crate#lid>.mesh.size.x");
});

Deno.test("references to instance children resolve; unknown ones are TAE7206 with paths", () => {
  const { level: resolved } = resolveLevel(
    level({
      entities: [
        { id: "crate-1", $prefab: "prefab.toy-crate" },
        { id: "watcher", camera: { follow: "crate-1/lid" } },
        { id: "abs", camera: { follow: "/crate-1" } },
      ],
      componentVersions: { camera: 1 },
    }),
    { registry, prefabs, levelScripts: null },
  );
  assertEquals(resolved.entries[2].data.camera, { follow: "crate-1/lid" });
  assertEquals(resolved.entries[3].data.camera, { follow: "crate-1" });
  const bad = level({
    entities: [{ id: "crate-1", $prefab: "prefab.toy-crate" }, {
      id: "w",
      camera: { follow: "crate-1/lidd" },
    }],
    componentVersions: { camera: 1 },
  });
  const error = assertThrows(
    () => resolveLevel(bad, { registry, prefabs, levelScripts: null }),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE7206"));
  assertEquals(error.problems[0].path, "entities[1].camera.follow");
});

Deno.test("a Level expanding past maxExpandedEntities is TAE7409", () => {
  const entities = Array.from(
    { length: 20 },
    (_, i) => ({ id: `stack-${i}`, $prefab: "prefab.crate-stack" }),
  );
  const document = level({ entities, componentVersions: {} });
  const limits = { ...DEFAULT_DOCUMENT_LIMITS, maxExpandedEntities: 100 };
  const error = assertThrows(
    () => resolveLevel(document, { registry, prefabs, levelScripts: null, limits }),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE7409"));
});
