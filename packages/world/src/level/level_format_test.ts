/**
 * The `level` and `prefab` formats (WLD-01, WLD-03, D2, D5, M04 §5.1, §6.1, §7.1): a valid Level
 * loads; every invalid shape is reported at once in one TAE7201 with paths (and its own code at the
 * start of each message): unknown keys, `$children` and unknown `$` keys, multi-segment, "root",
 * retired and duplicate ids, missing ids (TAE7301), incomplete componentVersions, `null` outside an
 * instance (TAE7408), `$overrides` without `$prefab`, `$add` outside a variant, runtime Components,
 * Level Portals with two targets, `settings.recipe` (TAE7312); Prefab roots (TAE7405) and parent
 * chains (TAE7406).
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { formatDocument, loadDocument } from "@toyart/assets";
import { createGame, isToyArtError, ToyArtError, type ValidationProblem } from "@toyart/engine";
import { prefabFormat } from "../prefabs/prefab_format.ts";
import { levelFormat } from "./level_format.ts";
import { yardLevel } from "./level_test_support.ts";

const registry = createGame({ headless: true }).world.registry;

/** The problems of loading `document` as a Level (empty when it loads). */
function levelProblems(document: unknown): readonly ValidationProblem[] {
  try {
    loadDocument(levelFormat, document, { registry });
    return [];
  } catch (error) {
    assert(isToyArtError(error, "TAE7201"), String(error));
    return (error as ToyArtError).problems;
  }
}

/** Asserts one problem at `path` whose message starts with `code`. */
function assertProblem(problems: readonly ValidationProblem[], path: string, code: string): void {
  assert(
    problems.some((p) => p.path === path && p.message.startsWith(code)),
    `no ${code} at ${path}: ${JSON.stringify(problems)}`,
  );
}

Deno.test("a valid Level loads, deep-frozen, and its canonical text is stable", () => {
  const document = loadDocument(levelFormat, yardLevel(), { registry });
  assert(Object.isFrozen(document.entities));
  const text = formatDocument(document);
  assertEquals(formatDocument(JSON.parse(text)), text);
  assertEquals(levelFormat.dependencies!(document, { registry }), [
    "prefab.crate-stack",
    "prefab.toy-crate",
  ]);
});

Deno.test("every invalid shape is listed at once with its path", () => {
  const problems = levelProblems(yardLevel({
    extra: 1,
    retiredIds: ["old-crate"],
    settings: { perspective: "full3d", recipe: "data.x", tint: 1 },
    componentVersions: { camera: 1, mesh: 1, transform: 1 },
    entities: [
      { id: "a/b", transform: {} },
      { id: "root", transform: {} },
      { id: "old-crate", transform: {} },
      { id: "dup", transform: {} },
      { id: "dup", transform: {} },
      { id: "kids", $children: [] },
      { id: "dollar", $magic: 1 },
      { id: "removed", mesh: null },
      { id: "loose", $overrides: { lid: {} } },
      { id: "added", $add: true },
      { id: "state", characterState: {} },
      { id: "lit", light: {} },
      { id: "portal", levelPortal: { level: "level.x", codeLevel: "codeX" } },
      { id: "bad", mesh: { shape: "blob" } },
    ],
  }));
  assertProblem(problems, "extra", "TAE7201");
  assertProblem(problems, "settings.recipe", "TAE7312");
  assertProblem(problems, "settings.tint", "TAE7201");
  assertProblem(problems, "entities[0].id", "TAE7201");
  assertProblem(problems, "entities[1].id", "TAE7201");
  assertProblem(problems, "entities[2].id", "TAE7201");
  assertProblem(problems, "entities[4].id", "TAE1009");
  assertProblem(problems, "entities[5].$children", "TAE7201");
  assertProblem(problems, "entities[6].$magic", "TAE7201");
  assertProblem(problems, "entities[7].mesh", "TAE7408");
  assertProblem(problems, "entities[8].$overrides", "TAE7408");
  assertProblem(problems, "entities[9].$add", "TAE7201");
  assertProblem(problems, "entities[10].characterState", "TAE7201");
  assertProblem(problems, "componentVersions", "TAE7201");
  assertProblem(problems, "entities[12].levelPortal", "TAE7201");
  assert(problems.some((p) => p.path === "entities[13].mesh.shape"), JSON.stringify(problems));
});

Deno.test("entries without an id are TAE7301 problems", () => {
  const problems = levelProblems(yardLevel({ entities: [{ transform: {} }] }));
  assertProblem(problems, "entities[0].id", "TAE7301");
});

Deno.test("a newer formatVersion is TAE7202; an unknown Component suggests a name", () => {
  const error = assertThrows(
    () => loadDocument(levelFormat, yardLevel({ formatVersion: 6 }), { registry }),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE7202"));
  const problems = levelProblems(
    yardLevel({ entities: [{ id: "a", mesj: {} }], componentVersions: { mesj: 1 } }),
  );
  assert(problems.some((p) => p.message.startsWith("TAE1001") && p.message.includes('"mesh"')));
});

/** The problems of loading `document` as a Prefab. */
function prefabProblems(document: unknown): readonly ValidationProblem[] {
  try {
    loadDocument(prefabFormat, document, { registry });
    return [];
  } catch (error) {
    assert(isToyArtError(error, "TAE7201"), String(error));
    return (error as ToyArtError).problems;
  }
}

Deno.test("Prefabs: entities[0] is the root without parent; children reach it through parent", () => {
  const base = {
    type: "prefab",
    formatVersion: 1,
    id: "prefab.p",
    componentVersions: { parent: 1, transform: 1 },
  };
  assertEquals(
    prefabProblems({
      ...base,
      entities: [{ id: "root", transform: {} }, { id: "a", parent: { entity: "root" } }],
    }),
    [],
  );
  const problems = prefabProblems({
    ...base,
    entities: [
      { id: "top", parent: { entity: "x" } },
      { id: "orphan", transform: {} },
      { id: "far", parent: { entity: "/absolute" } },
    ],
  });
  assertProblem(problems, "entities[0].id", "TAE7405");
  assertProblem(problems, "entities[0].parent", "TAE7405");
  assertProblem(problems, "entities[1].parent", "TAE7406");
  assertProblem(problems, "entities[2].parent", "TAE7406");
  const variant = prefabProblems({
    ...base,
    base: "prefab.q",
    entities: [{ id: "lid", mesh: null }, { id: "new", $add: true }],
  });
  assertEquals(variant.filter((p) => !p.message.startsWith("TAE7201: componentVersions")), []);
});
