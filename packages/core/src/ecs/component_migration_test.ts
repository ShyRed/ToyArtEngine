/**
 * Component migrations (M04 §4.1, rule R4, WLD-05): steps run from the stored version; "full" mode
 * fills the step's old `defaults` before `migrate`, "patch" mode never does; the leaf diff reports
 * dropped fields (TAE7204 in the message) and a stored version newer than the registered one is
 * TAE7207.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { ValidationProblem } from "../errors/toyart_error.ts";
import { defineComponent } from "./component.ts";
import { migrateComponentData } from "./component_migration.ts";
import { field } from "./schema.ts";

/**
 * The R4 pattern: version 1 stored `speed` with default 4; version 2 renamed it `maxSpeed` and
 * changed the default to 6. Compact version-1 files that omit `speed` meant 4, and still do.
 */
const Mover = defineComponent("migrationMover", {
  doc: "Moves an Entity.",
  version: 2,
  migrations: [{
    from: 1,
    doc: "speed became maxSpeed; its default changed from 4 to 6.",
    moves: { speed: "maxSpeed" },
    defaults: { speed: 4 },
    migrate: ({ speed, ...rest }) => (speed === undefined ? rest : { ...rest, maxSpeed: speed }),
  }],
  fields: {
    maxSpeed: field.number({ default: 6 }),
    ground: field.object({ friction: field.number({ default: 1 }) }),
  },
});

Deno.test("full mode: old defaults are filled before migrate (a compact v1 entry keeps meaning 4)", () => {
  const problems: ValidationProblem[] = [];
  assertEquals(migrateComponentData(Mover, {}, 1, "full", problems), { maxSpeed: 4 });
  assertEquals(migrateComponentData(Mover, { speed: 9 }, 1, "full", problems), { maxSpeed: 9 });
  assertEquals(problems, []);
});

Deno.test("patch mode: nothing is filled, so an inheriting patch stays inheriting", () => {
  const problems: ValidationProblem[] = [];
  assertEquals(migrateComponentData(Mover, {}, 1, "patch", problems), {});
  assertEquals(
    migrateComponentData(Mover, { ground: { friction: 2 } }, 1, "patch", problems),
    { ground: { friction: 2 } },
  );
  assertEquals(migrateComponentData(Mover, { speed: 3 }, 1, "patch", problems), { maxSpeed: 3 });
  assertEquals(problems, []);
});

Deno.test("current data is returned unchanged; the input is never mutated", () => {
  const input = { speed: 5 };
  const output = migrateComponentData(Mover, input, 1, "full", []);
  assertEquals(input, { speed: 5 });
  assertEquals(output, { maxSpeed: 5 });
  const current = { maxSpeed: 7 };
  assertEquals(migrateComponentData(Mover, current, 2, "full", []), { maxSpeed: 7 });
});

Deno.test("nested defaults create the missing object in full mode only", () => {
  const Nested = defineComponent("migrationNested", {
    doc: "Nested default.",
    version: 2,
    migrations: [{
      from: 1,
      doc: "ground.maxSpeed default changed.",
      defaults: { "ground.maxSpeed": 3 },
      migrate: (data) => data,
    }],
    fields: { ground: field.object({ maxSpeed: field.number({ default: 5 }) }) },
  });
  assertEquals(migrateComponentData(Nested, {}, 1, "full", []), { ground: { maxSpeed: 3 } });
  assertEquals(
    migrateComponentData(Nested, { ground: { maxSpeed: 8 } }, 1, "full", []),
    { ground: { maxSpeed: 8 } },
  );
  assertEquals(migrateComponentData(Nested, {}, 1, "patch", []), {});
});

Deno.test("a step that drops a field without declaring it is TAE7204 (leaves added by defaults count)", () => {
  const Lossy = defineComponent("migrationLossy", {
    doc: "Drops a field.",
    version: 2,
    migrations: [{
      from: 1,
      doc: "Forgets legacy and the defaulted speed.",
      defaults: { speed: 4 },
      migrate: ({ legacy: _legacy, speed: _speed, ...rest }) => rest,
    }],
    fields: { name: field.string({ default: "" }) },
  });
  const problems: ValidationProblem[] = [];
  migrateComponentData(Lossy, { legacy: 1, name: "a" }, 1, "full", problems, "entities[2].lossy");
  assertEquals(problems.map((problem) => problem.path), [
    "entities[2].lossy.legacy",
    "entities[2].lossy.speed",
  ]);
  assert(problems.every((problem) => problem.message.startsWith("TAE7204: dropped by")));
  assert(problems[0].message.includes("component migrationLossy 1 -> 2"));
  const unchecked: ValidationProblem[] = [];
  migrateComponentData(Lossy, { legacy: 1 }, 1, "full", unchecked, "", { checkLeaves: false });
  assertEquals(unchecked, []);
});

Deno.test("a stored version newer than the registered Component is TAE7207", () => {
  const problems: ValidationProblem[] = [];
  const data = { maxSpeed: 1 };
  assertEquals(migrateComponentData(Mover, data, 3, "full", problems, "entities[0].mover"), data);
  assertEquals(problems.length, 1);
  assertEquals(problems[0].path, "entities[0].mover");
  assert(problems[0].message.startsWith("TAE7207"));
  const invalid: ValidationProblem[] = [];
  migrateComponentData(Mover, data, 0, "full", invalid);
  assertEquals(invalid.length, 1);
});
