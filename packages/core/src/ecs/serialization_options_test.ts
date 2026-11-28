/**
 * The M04 core skeleton (M04 §4.1–§4.4): Component serialization options and their defaults, the
 * TAE1011 migration check, reserved names (TAE1004), the `assetId` / `stableId` string formats,
 * `tick` fields being runtime by default, `optional(entity)` rejected (TAE1005), the Stable ID
 * patterns and the `uid` Component.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { type ErrorCode, isToyArtError, ToyArtError } from "../errors/toyart_error.ts";
import { Uid } from "./builtin_components.ts";
import { defineComponent } from "./component.ts";
import { migrateComponentData } from "./component_migration.ts";
import { validateData } from "./field_values.ts";
import { assertValidName } from "./names.ts";
import { field } from "./schema.ts";
import { ENTRY_ID_PATTERN, isLocalRef, isStableId, STABLE_ID_PATTERN } from "./stable_ids.ts";

function throwsCode(fn: () => unknown, code: ErrorCode): ToyArtError {
  const error = assertThrows(fn, ToyArtError);
  assert(isToyArtError(error, code), `expected ${code}, got ${error.code}: ${error.message}`);
  return error;
}

Deno.test("defineComponent: version 1, authored, persisted, no migrations or former names by default", () => {
  const plain = defineComponent("serialPlain", { doc: "Plain.", fields: {} });
  assertEquals(
    [plain.version, plain.authored, plain.persist, plain.migrations, plain.formerNames],
    [1, true, true, [], []],
  );
  const derived = defineComponent("serialDerived", {
    doc: "Derived.",
    authored: false,
    persist: false,
    formerNames: ["oldDerived"],
    fields: {},
  });
  assertEquals([derived.authored, derived.persist, derived.formerNames], [false, false, [
    "oldDerived",
  ]]);
});

Deno.test("TAE1011: migrations must cover versions 1..version-1 exactly once", () => {
  const step = (from: number) => ({ from, doc: "Step.", migrate: (data: object) => ({ ...data }) });
  throwsCode(() => defineComponent("serialV3", { doc: "x", version: 3, fields: {} }), "TAE1011");
  throwsCode(
    () => defineComponent("serialV3b", { doc: "x", version: 3, migrations: [step(2)], fields: {} }),
    "TAE1011",
  );
  throwsCode(
    () => defineComponent("serialV1", { doc: "x", migrations: [step(1)], fields: {} }),
    "TAE1011",
  );
  const ok = defineComponent("serialV2", {
    doc: "x",
    version: 2,
    migrations: [step(1)],
    fields: {},
  });
  assertEquals(ok.version, 2);
});

Deno.test("migrateComponentData applies the steps from the stored version", () => {
  const mover = defineComponent("serialMover", {
    doc: "Moves.",
    version: 2,
    migrations: [{
      from: 1,
      doc: "speed became maxSpeed.",
      moves: { speed: "maxSpeed" },
      migrate: ({ speed, ...rest }) => (speed === undefined ? rest : { ...rest, maxSpeed: speed }),
    }],
    fields: { maxSpeed: field.number({ default: 4 }) },
  });
  assertEquals(migrateComponentData(mover, { speed: 5 }, 1, "full", []), { maxSpeed: 5 });
  assertEquals(migrateComponentData(mover, { maxSpeed: 6 }, 2, "full", []), { maxSpeed: 6 });
});

Deno.test("TAE1004: __proto__, constructor and prototype are never valid names", () => {
  for (const name of ["__proto__", "constructor", "prototype"]) {
    throwsCode(() => assertValidName("Component", name), "TAE1004");
    throwsCode(() => assertValidName("Resource", name), "TAE1004");
  }
  throwsCode(
    () => defineComponent("serialRenamed", { doc: "x", formerNames: ["Bad"], fields: {} }),
    "TAE1004",
  );
});

Deno.test("field.assetId and field.stableId: defaults, limits and format validation", () => {
  const mesh = field.assetId("mesh", { dependency: false });
  assertEquals(
    [mesh.kind, mesh.default, mesh.maxLength, mesh.format, mesh.assetType, mesh.dependency],
    ["string", "", 96, "assetId", "mesh", false],
  );
  const stable = field.stableId();
  assertEquals([stable.default, stable.maxLength, stable.format], ["", 512, "stableId"]);
  const fields = { asset: mesh, uid: stable };
  assertEquals(validateData(fields, { asset: "", uid: "" }), []);
  assertEquals(validateData(fields, { asset: "mesh.toy-car", uid: "crate-1/lid" }), []);
  const problems = validateData(fields, { asset: "texture.felt", uid: "Crate 1" });
  assertEquals(problems.map((problem) => problem.path), ["asset", "uid"]);
  assertEquals(validateData(fields, { asset: "Mesh/Toy Car", uid: "root" }).length, 2);
});

Deno.test("tick fields are runtime unless { runtime: false }; optional(entity) is TAE1005", () => {
  assertEquals(field.tick().runtime, true);
  assertEquals(field.tick({ runtime: false }).runtime, false);
  assertEquals(field.number({ runtime: true }).runtime, true);
  assertEquals(field.number().runtime, undefined);
  throwsCode(() => field.optional(field.entity()), "TAE1005");
});

Deno.test("Stable ID patterns: segments, the root reserve, the scope reserve and local refs", () => {
  for (const id of ["player", "crate-1", "crate-1/lid", "stack/top/lid", "a".repeat(40)]) {
    assert(isStableId(id), id);
  }
  for (const id of ["", "root", "root/lid", "Crate", "a:b", "-a", "a//b", "a".repeat(41)]) {
    assert(!isStableId(id), id);
  }
  assert(!isStableId(Array.from({ length: 13 }, () => "a".repeat(39)).join("/")), "> 512");
  assert(ENTRY_ID_PATTERN.test("root") && !ENTRY_ID_PATTERN.test("a/b"));
  assert(STABLE_ID_PATTERN.test("gear-2"));
  assert(isLocalRef("~1") && isLocalRef("~42") && !isLocalRef("~0") && !isLocalRef("1"));
});

Deno.test("uid: a non-visual, non-authored, persisted Component holding a Stable ID", () => {
  assertEquals([Uid.name, Uid.visual, Uid.authored, Uid.persist], ["uid", false, false, true]);
  assertEquals(Uid.fields.value.format, "stableId");
});
