/**
 * Document migrations (M04 §3.4, WLD-05, D3): steps run in order from the stored version, each one
 * checked by the path-based leaf diff (a move, a removal, and an undeclared drop that is TAE7204);
 * `$schema` is kept and never passed to a step; newer versions are TAE7202 and other types TAE7205.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { field, isToyArtError, ToyArtError } from "@toyart/core";
import { defineDocumentFormat, type DocumentMigration } from "./document_format.ts";
import { migrateDocument } from "./migrate_document.ts";

/** v1 { title, speed, legacy } -> v2 { name, speed, legacy } -> v3 { name, motion: { speed } }. */
const steps: DocumentMigration[] = [
  {
    from: 1,
    doc: "title became name.",
    moves: { title: "name" },
    migrate: ({ title, ...rest }) => ({ ...rest, name: title }),
  },
  {
    from: 2,
    doc: "speed moved into motion; legacy was removed.",
    moves: { speed: "motion.speed" },
    removes: ["legacy"],
    migrate: ({ speed, legacy: _legacy, ...rest }) => ({ ...rest, motion: { speed } }),
  },
];

const toyFormat = defineDocumentFormat({
  type: "migrationToy",
  formatVersion: 3,
  doc: "Test-only.",
  fileSuffix: ".toy.json",
  fields: { name: field.string(), motion: field.object({ speed: field.number() }) },
  migrations: steps,
});

Deno.test("steps apply in order; $schema is kept and never seen by a step", () => {
  const seen: unknown[] = [];
  const watched = defineDocumentFormat({
    ...toyFormat,
    migrations: steps.map((step) => ({
      ...step,
      migrate: (body: Record<string, unknown>) => {
        seen.push(body.$schema);
        return step.migrate(body);
      },
    })),
  });
  const raw = {
    $schema: "./toy.schema.json",
    type: "migrationToy",
    formatVersion: 1,
    title: "T",
    speed: 2,
    legacy: true,
  };
  const result = migrateDocument(watched, raw);
  assertEquals(result.body, {
    $schema: "./toy.schema.json",
    type: "migrationToy",
    formatVersion: 3,
    name: "T",
    motion: { speed: 2 },
  });
  assertEquals(result.fromVersion, 1);
  assertEquals(result.steps, [
    "title became name.",
    "speed moved into motion; legacy was removed.",
  ]);
  assertEquals(seen, [undefined, undefined]);
  assertEquals(raw.title, "T", "the raw value is not mutated");
});

Deno.test("a current document passes through with no steps", () => {
  const raw = { type: "migrationToy", formatVersion: 3, name: "x", motion: { speed: 1 } };
  const result = migrateDocument(toyFormat, raw);
  assertEquals([result.steps, result.fromVersion], [[], 3]);
  assertEquals(result.body, raw);
});

Deno.test("an undeclared drop is TAE7204 with every path; checkLeaves: false skips the check", () => {
  const lossy = defineDocumentFormat({
    ...toyFormat,
    type: "migrationLossy",
    formatVersion: 2,
    migrations: [{
      from: 1,
      doc: "Forgets two fields.",
      migrate: ({ title: _title, extra: _extra, ...rest }) => rest,
    }],
  });
  const raw = { type: "migrationLossy", formatVersion: 1, title: "T", extra: { a: [1] }, kept: 1 };
  const error = assertThrows(() => migrateDocument(lossy, raw), ToyArtError);
  assert(isToyArtError(error, "TAE7204"));
  assertEquals(error.problems.map((problem) => problem.path), ["extra.a[]", "title"]);
  assert(error.message.includes("migrationLossy 1 -> 2"));
  assertEquals(migrateDocument(lossy, raw, { checkLeaves: false }).body, {
    type: "migrationLossy",
    formatVersion: 2,
    kept: 1,
  });
});

Deno.test("TAE7202 for a newer formatVersion, TAE7205 for another type, TAE7201 for a bad envelope", () => {
  const newer = assertThrows(
    () =>
      migrateDocument(toyFormat, { type: "migrationToy", formatVersion: 4 }, {
        file: "a.toy.json",
      }),
    ToyArtError,
  );
  assert(isToyArtError(newer, "TAE7202") && newer.message.includes("a.toy.json"));
  const other = assertThrows(
    () => migrateDocument(toyFormat, { type: "level", formatVersion: 1 }),
    ToyArtError,
  );
  assert(isToyArtError(other, "TAE7205"));
  const bad = assertThrows(() => migrateDocument(toyFormat, { formatVersion: 1 }), ToyArtError);
  assert(isToyArtError(bad, "TAE7201"));
});
