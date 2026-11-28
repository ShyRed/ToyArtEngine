/**
 * Prefab resolution (WLD-03, WLD-05, M04 §7.2, exit criterion 3): the precedence table (base ->
 * variant -> enclosing overrides -> instance; null removes), per-layer Component migrations (patch
 * mode fills no old default), `$add` and patch-entry rules, `renamed` child paths, cycles, nesting
 * depth and the expansion limit.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { DEFAULT_DOCUMENT_LIMITS } from "@toyart/assets";
import {
  createGame,
  type ErrorCode,
  isToyArtError,
  type RegistryView,
  ToyArtError,
} from "@toyart/engine";
import { moverPlugin, prefabFixtures } from "../test_support.ts";
import type { PrefabDocument } from "./prefab_document.ts";
import { mapRenamedPaths, type PrefabSource, resolvePrefab } from "./resolve_prefab.ts";
import { worldErrors } from "../world_errors.ts";

/** A registry with every engine Component plus `worldMover`. */
function registry(): RegistryView {
  const game = createGame({ headless: true, plugins: [moverPlugin] });
  return game.world.registry;
}

/** A source over documents by id (unknown ids are TAE7401). */
function source(documents: readonly Record<string, unknown>[]): PrefabSource {
  const byId = new Map(documents.map((document) => [String(document.id), document]));
  return {
    document(id) {
      return (byId.get(id) as PrefabDocument | undefined) ??
        worldErrors.unknownPrefab({ prefab: id, candidates: [] });
    },
  };
}

/** A Prefab document with defaults filled in. */
function prefab(id: string, entities: unknown[], extra: Record<string, unknown> = {}) {
  return {
    type: "prefab",
    formatVersion: 1,
    id,
    componentVersions: { mesh: 1, worldMover: 2, parent: 1, transform: 1 },
    entities,
    ...extra,
  };
}

/** Asserts a ToyArtError code. */
function assertCode(fn: () => unknown, code: ErrorCode): ToyArtError {
  const error = assertThrows(fn, ToyArtError);
  assert(isToyArtError(error, code), `expected ${code}: ${error.message}`);
  return error;
}

const reg = registry();

Deno.test("precedence: base, variant, enclosing override and null removal", async () => {
  const documents = await prefabFixtures();
  const outer = prefab("prefab.outer", [
    { id: "root", transform: {} },
    {
      id: "red",
      $prefab: "prefab.toy-crate-red",
      parent: { entity: "root" },
      $overrides: { lid: { mesh: { family: "clay" } }, "gear/axle": { mesh: null } },
    },
  ]);
  const resolved = resolvePrefab("prefab.outer", {
    registry: reg,
    source: source([...documents, outer]),
  });
  const byPath = new Map(resolved.entries.map((entry) => [entry.path, entry]));
  assertEquals(resolved.entries.map((entry) => entry.path), [
    "",
    "red",
    "red/lid",
    "red/gear",
    "red/gear/axle",
  ]);
  const mesh = (path: string) => byPath.get(path)!.data.mesh as Record<string, unknown> | undefined;
  assertEquals(mesh("red")?.color, "hazard", "variant over base");
  assertEquals(
    (mesh("red")?.size as { x: number }).x,
    0.8,
    "base keeps fields the variant does not patch",
  );
  assertEquals(mesh("red/lid")?.color, "tomato");
  assertEquals(mesh("red/lid")?.family, "clay", "enclosing override over the variant chain");
  assertEquals(mesh("red/gear/axle"), undefined, "null removes the Component");
  assertEquals((byPath.get("red/gear")!.data.parent as Record<string, unknown>).entity, "red/lid");
  assertEquals(byPath.get("red/lid")!.prefab, "prefab.toy-crate");
  assertEquals(byPath.get("red/gear")!.prefab, "prefab.gear");
  assertEquals(resolved.documents, [
    "prefab.gear",
    "prefab.outer",
    "prefab.toy-crate",
    "prefab.toy-crate-red",
  ]);
});

Deno.test("each layer migrates with its own componentVersions; patch mode fills no old default", () => {
  const base = prefab("prefab.worldMover-base", [{ id: "root", worldMover: { maxSpeed: 6 } }]);
  const patchV1 = prefab("prefab.worldMover-patch", [
    { id: "root", transform: {} },
    { id: "child", $prefab: "prefab.worldMover-base", parent: { entity: "root" }, worldMover: {} },
  ], { componentVersions: { worldMover: 1, parent: 1, transform: 1 } });
  const fullV1 = prefab("prefab.worldMover-full", [{ id: "root", worldMover: {} }], {
    componentVersions: { worldMover: 1 },
  });
  const ctx = { registry: reg, source: source([base, patchV1, fullV1]) };
  const child = resolvePrefab("prefab.worldMover-patch", ctx).entries.find((entry) =>
    entry.path === "child"
  )!;
  assertEquals(child.data.worldMover, { maxSpeed: 6 }, "patch mode: the instance patch inherits 6");
  const full = resolvePrefab("prefab.worldMover-full", ctx).entries[0];
  assertEquals(full.data.worldMover, { maxSpeed: 3 }, "full mode: the v1 default 3 is filled");
});

Deno.test("an $add id the base gained is TAE7201; an unknown patch id is TAE7406", async () => {
  const documents = await prefabFixtures();
  const collides = prefab("prefab.collides", [{
    id: "lid",
    $add: true,
    parent: { entity: "root" },
  }], {
    base: "prefab.toy-crate",
  });
  const error = assertCode(
    () =>
      resolvePrefab("prefab.collides", { registry: reg, source: source([...documents, collides]) }),
    "TAE7201",
  );
  assert(error.problems.some((p) => p.message.includes('gained an entity "lid"')));
  const unknown = prefab("prefab.unknown-patch", [{ id: "lidd", mesh: { color: "ink" } }], {
    base: "prefab.toy-crate",
  });
  assertCode(
    () =>
      resolvePrefab("prefab.unknown-patch", {
        registry: reg,
        source: source([...documents, unknown]),
      }),
    "TAE7406",
  );
});

Deno.test("a renamed child path keeps an old $overrides key working", async () => {
  const documents = await prefabFixtures();
  const crate = documents.find((document) => document.id === "prefab.toy-crate")! as {
    entities: Record<string, unknown>[];
  };
  const renamedCrate = {
    ...crate,
    renamed: { lid: "cover" },
    entities: crate.entities.map((entry) => entry.id === "lid" ? { ...entry, id: "cover" } : entry),
  };
  const user = prefab("prefab.user", [
    { id: "root", transform: {} },
    {
      id: "crate",
      $prefab: "prefab.toy-crate",
      parent: { entity: "root" },
      $overrides: { lid: { mesh: { color: "ink" } } },
    },
  ]);
  const others = documents.filter((document) => document.id !== "prefab.toy-crate");
  const resolved = resolvePrefab("prefab.user", {
    registry: reg,
    source: source([...others, renamedCrate, user]),
  });
  const cover = resolved.entries.find((entry) => entry.path === "crate/cover")!;
  assertEquals((cover.data.mesh as Record<string, unknown>).color, "ink");
  assertEquals(mapRenamedPaths(resolved, "crate/lid"), "crate/cover");
  assertEquals(mapRenamedPaths(resolved, "crate/lid/knob"), "crate/cover/knob");
  assertEquals(mapRenamedPaths(resolved, "root"), "root");
});

Deno.test("unknown override paths are TAE7407 with did-you-mean", async () => {
  const documents = await prefabFixtures();
  const typo = prefab("prefab.typo", [
    { id: "root", transform: {} },
    {
      id: "crate",
      $prefab: "prefab.toy-crate",
      parent: { entity: "root" },
      $overrides: { lidd: {} },
    },
  ]);
  const error = assertCode(
    () => resolvePrefab("prefab.typo", { registry: reg, source: source([...documents, typo]) }),
    "TAE7407",
  );
  assert(error.message.includes('"lid"'));
});

Deno.test("cycles are TAE7403, nesting deeper than 8 is TAE7404, fan-out past the limit TAE7409", () => {
  const a = prefab("prefab.a", [{ id: "root", $prefab: "prefab.b" }]);
  const b = prefab("prefab.b", [{ id: "root", $prefab: "prefab.a" }]);
  const cycle = assertCode(
    () => resolvePrefab("prefab.a", { registry: reg, source: source([a, b]) }),
    "TAE7403",
  );
  assert(cycle.message.includes("prefab.a -> prefab.b -> prefab.a"));

  const chain = Array.from(
    { length: 10 },
    (_, i) =>
      prefab(
        `prefab.level-${i}`,
        i === 9 ? [{ id: "root", transform: {} }] : [
          { id: "root", transform: {} },
          { id: "next", $prefab: `prefab.level-${i + 1}`, parent: { entity: "root" } },
        ],
      ),
  );
  assertCode(
    () => resolvePrefab("prefab.level-0", { registry: reg, source: source(chain) }),
    "TAE7404",
  );
  assertEquals(
    resolvePrefab("prefab.level-2", { registry: reg, source: source(chain) }).entries.length,
    8,
  );

  const leaf = prefab("prefab.leaf", [{ id: "root", transform: {} }]);
  const fan = (id: string, child: string) =>
    prefab(id, [
      { id: "root", transform: {} },
      ...Array.from(
        { length: 30 },
        (_, i) => ({ id: `c${i}`, $prefab: child, parent: { entity: "root" } }),
      ),
    ]);
  const documents = [
    leaf,
    fan("prefab.fan-1", "prefab.leaf"),
    fan("prefab.fan-2", "prefab.fan-1"),
    fan("prefab.fan-3", "prefab.fan-2"),
  ];
  const limits = { ...DEFAULT_DOCUMENT_LIMITS, maxExpandedEntities: 20_000 };
  const error = assertCode(
    () => resolvePrefab("prefab.fan-3", { registry: reg, source: source(documents), limits }),
    "TAE7409",
  );
  assert(error.message.includes("prefab.fan-3"));
  assertEquals(
    resolvePrefab("prefab.fan-2", { registry: reg, source: source(documents), limits }).entries
      .length,
    1 + 30 * 31,
  );
});

Deno.test("a child that does not reach the root after a variant's $add is TAE7406", async () => {
  const documents = await prefabFixtures();
  const orphan = prefab("prefab.orphan", [{ id: "loose", $add: true, mesh: {} }], {
    base: "prefab.toy-crate",
  });
  assertCode(
    () => resolvePrefab("prefab.orphan", { registry: reg, source: source([...documents, orphan]) }),
    "TAE7406",
  );
});
