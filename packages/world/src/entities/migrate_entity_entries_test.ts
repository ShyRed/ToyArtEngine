/**
 * Per-layer Component migrations (WLD-05, R5, M04 §4.1): former Component names are renamed (their
 * version carries over), a used Component without a `componentVersions` entry is TAE7201, entries
 * migrate in their mode (complete entries fill old defaults, instance patches and `$overrides` do
 * not), a too-new version is TAE7207, and the result lists current versions only.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, type ValidationProblem } from "@toyart/engine";
import { moverPlugin } from "../test_support.ts";
import { migrateEntityEntries } from "./migrate_entity_entries.ts";
import { entryMode } from "./validate_entries.ts";

const registry = createGame({ headless: true, plugins: [moverPlugin] }).world.registry;

/** Migrates `entries` with Level modes. */
function migrate(entries: unknown[], versions: Record<string, unknown>) {
  const problems: ValidationProblem[] = [];
  const result = migrateEntityEntries(
    entries as Record<string, unknown>[],
    versions,
    registry,
    problems,
    {
      modeOf: (entry) => entryMode(entry, false),
    },
  );
  // Loosely typed: the test Component is not in every program's ComponentTypes map.
  const migrated = result.entries as unknown as readonly Record<string, unknown>[];
  return { ...result, entries: migrated, problems };
}

Deno.test("full entries fill old defaults; instance patches and $overrides do not", () => {
  const { entries, componentVersions, problems } = migrate([
    { id: "plain", worldMover: {} },
    { id: "explicit", worldMover: { speed: 5 } },
    { id: "inst", $prefab: "prefab.x", worldMover: {}, $overrides: { arm: { worldMover: {} } } },
  ], { worldMover: 1 });
  assertEquals(problems, []);
  assertEquals(entries[0], { id: "plain", worldMover: { maxSpeed: 3 } });
  assertEquals(entries[1], { id: "explicit", worldMover: { maxSpeed: 5 } });
  assertEquals(entries[2], {
    id: "inst",
    $prefab: "prefab.x",
    worldMover: {},
    $overrides: { arm: { worldMover: {} } },
  });
  assertEquals(componentVersions, { worldMover: 2 });
});

Deno.test("a former Component name is renamed before migrating; its version carries over", () => {
  const { entries, componentVersions, problems } = migrate(
    [{ id: "w", worldWalker: { speed: 2 } }],
    {
      worldWalker: 1,
    },
  );
  assertEquals(problems, []);
  assertEquals(entries[0], { id: "w", worldMover: { maxSpeed: 2 } });
  assertEquals(componentVersions, { worldMover: 2 });
});

Deno.test("R5: a used Component without an entry is TAE7201, never 'assume version 1'", () => {
  const { entries, problems } = migrate([{ id: "m", worldMover: { maxSpeed: 5 } }], {});
  assertEquals(entries[0], { id: "m", worldMover: { maxSpeed: 5 } }, "not silently migrated");
  assertEquals(problems.length, 1);
  assert(
    problems[0].message.startsWith(
      'TAE7201: componentVersions lacks "worldMover" (current version 2)',
    ),
  );
});

Deno.test("a too-new stored version is TAE7207; unused entries are kept at current versions", () => {
  const { problems, componentVersions } = migrate([{ id: "m", worldMover: {} }], {
    worldMover: 3,
    light: 1,
  });
  assert(problems.some((p) => p.message.startsWith("TAE7207")));
  assertEquals(componentVersions, { light: 1, worldMover: 2 });
});

Deno.test("the input layer is never mutated (documents are frozen)", () => {
  const entries = Object.freeze([Object.freeze({ id: "plain", worldMover: Object.freeze({}) })]);
  const { entries: migrated } = migrate(
    entries as unknown as unknown[],
    Object.freeze({ worldMover: 1 }),
  );
  assertEquals(migrated[0], { id: "plain", worldMover: { maxSpeed: 3 } });
  assertEquals(entries[0].worldMover, {});
});
