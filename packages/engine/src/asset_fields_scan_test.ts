/**
 * Invariant D8 (M04 §1): Assets are referenced by Asset ID only. A schema scan over every Component
 * a default headless Game registers: each field whose doc mentions an Asset is a `field.assetId`
 * string (format "assetId"), `levelPortal.level` is a link (`dependency: false`), and the doc of
 * `levelPortal.codeLevel` (a code Level, not an Asset) never says "Asset".
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FieldDef, Fields } from "@toyart/core";
import { createGame } from "../mod.ts";

/** One field found by the scan: its dotted path and definition. */
interface ScannedField {
  readonly path: string;
  readonly def: FieldDef;
}

/** Every field of `fields`, nested ones included (optional, list, record, object and variant). */
function scanFields(fields: Fields, prefix: string, out: ScannedField[]): ScannedField[] {
  for (const name of Object.keys(fields)) scanField(fields[name], `${prefix}.${name}`, out);
  return out;
}

function scanField(def: FieldDef, path: string, out: ScannedField[]): void {
  out.push({ path, def });
  switch (def.kind) {
    case "optional":
      scanField(def.field, path, out);
      break;
    case "list":
      scanField(def.item, `${path}[]`, out);
      break;
    case "record":
      scanField(def.value, `${path}{}`, out);
      break;
    case "object":
      scanFields(def.fields, path, out);
      break;
    case "variant":
      for (const name of Object.keys(def.cases)) {
        scanFields(def.cases[name], `${path}<${name}>`, out);
      }
      break;
  }
}

/** The doc of a field definition, if any. */
function docOf(def: FieldDef): string {
  return typeof (def as { doc?: unknown }).doc === "string" ? (def as { doc: string }).doc : "";
}

const game = createGame({ headless: true });
const scanned = game.world.registry.components().flatMap((component) =>
  scanFields(component.fields, component.name, [])
);
const byPath = new Map(scanned.map((field) => [field.path, field.def]));

Deno.test("D8: every field whose doc mentions an Asset is a field.assetId string", () => {
  const offenders = scanned.filter(({ def }) =>
    def.kind !== "optional" && /\bAssets?\b/.test(docOf(def)) &&
    !(def.kind === "string" && (def as { format?: string }).format === "assetId")
  ).map(({ path }) => path);
  assertEquals(offenders, []);
});

Deno.test("D8: the built-in Asset fields are assetId strings; portal targets are links", () => {
  for (const path of ["model.asset", "model.texture", "animator.graph", "prefabInstance.prefab"]) {
    const def = byPath.get(path);
    assert(def !== undefined, `${path} is registered`);
    const inner = def.kind === "optional" ? def.field : def;
    assertEquals((inner as { format?: string }).format, "assetId", path);
  }
  const level = byPath.get("levelPortal.level") as { format?: string; dependency?: boolean };
  assertEquals([level.format, level.dependency], ["assetId", false]);
  const codeLevel = byPath.get("levelPortal.codeLevel")!;
  assert(!/asset/i.test(docOf(codeLevel)), docOf(codeLevel));
});
