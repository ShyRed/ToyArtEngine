/**
 * Schema-driven walks over Component data: every Asset ID, Stable ID and Entity reference a value
 * holds, and every key the schema no longer knows. Shared by the Problems panel (EDT-22) and
 * "Find usages" in the asset browser (EDT-07).
 *
 * @module
 */

import { assertNever, type FieldDef, type Fields } from "@toyart/core";

/** One reference found in Component data. */
export interface FoundReference {
  readonly kind: "assetId" | "stableId" | "entity";
  /** Dotted path below the Component ("shape.parts[1].asset"). */
  readonly path: string;
  /** The Asset ID or Stable ID text, or the EntityId number. */
  readonly value: string | number;
}

/** Joins a path and a key ("a" + "b" = "a.b"; "" + "b" = "b"). */
function join(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Every non-empty Asset ID, Stable ID and non-null Entity reference in `data`. */
export function findReferences(fields: Fields, data: unknown): readonly FoundReference[] {
  const found: FoundReference[] = [];
  walkObject(fields, data, "", found);
  return found;
}

function walkObject(fields: Fields, data: unknown, path: string, found: FoundReference[]): void {
  if (!isRecord(data)) return;
  for (const [name, field] of Object.entries(fields)) {
    walkField(field, data[name], join(path, name), found);
  }
}

function walkField(field: FieldDef, value: unknown, path: string, found: FoundReference[]): void {
  switch (field.kind) {
    case "string":
      if (field.format !== undefined && typeof value === "string" && value !== "") {
        found.push({ kind: field.format, path, value });
      }
      return;
    case "entity":
      if (typeof value === "number") found.push({ kind: "entity", path, value });
      return;
    case "list":
      if (Array.isArray(value)) {
        value.forEach((item, index) => walkField(field.item, item, `${path}[${index}]`, found));
      }
      return;
    case "object":
      walkObject(field.fields, value, path, found);
      return;
    case "record":
      if (isRecord(value)) {
        for (const [key, item] of Object.entries(value)) {
          walkField(field.value, item, join(path, key), found);
        }
      }
      return;
    case "variant": {
      if (!isRecord(value)) return;
      const cases = field.cases[String(value[field.tag])];
      if (cases !== undefined) walkObject(cases, value, path, found);
      return;
    }
    case "optional":
      if (value !== undefined) walkField(field.field, value, path, found);
      return;
    case "number":
    case "integer":
    case "boolean":
    case "enum":
    case "literal":
    case "color":
    case "hex":
    case "vec2":
    case "vec3":
    case "quat":
    case "range":
    case "tick":
      return;
    default:
      assertNever(field);
  }
}

/** Paths of keys in `data` that `fields` does not declare (fields removed by a hot reload). */
export function unknownKeys(fields: Fields, data: unknown, path = ""): readonly string[] {
  if (!isRecord(data)) return [];
  const out: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    const field = fields[key];
    if (field === undefined) {
      out.push(join(path, key));
      continue;
    }
    if (field.kind === "object") out.push(...unknownKeys(field.fields, value, join(path, key)));
  }
  return out;
}
