/**
 * JSON Schema of a core `Fields` schema (M04 §4.5, DEV-15): the generator behind every committed
 * schema under `schemas/` (generalized from the Style Preset schema writer of M03).
 *
 * @module
 */

import { isPlainObject } from "./field_value_helpers.ts";
import { assertNever, type FieldDef, type Fields } from "./schema.ts";
import { STABLE_ID_SEGMENT } from "./stable_ids.ts";

type JsonSchema = Record<string, unknown>;

/** Options of {@link fieldsJsonSchema}. */
interface SchemaOptions {
  readonly authored: boolean;
  readonly patch: boolean;
}

const HEX_PATTERN = "^#[0-9A-Fa-f]{6}$";
const COLOR_PATTERN = "^(#[0-9A-Fa-f]{6}|[a-z][a-z0-9-]*)$";
/** Asset ID body after the prefix (same rule as validation, `string_formats.ts`). */
const ASSET_NAME = "[a-z0-9]+(-[a-z0-9]+)*";
const ASSET_PREFIXES: Readonly<Record<string, string>> = {
  mesh: "mesh",
  texture: "texture",
  level: "level",
  prefab: "prefab",
  animationGraph: "anim",
  data: "data",
  dataTable: "table",
  recipe: "recipe",
  audio: "audio",
  midi: "midi",
  dialogue: "dialogue",
  worldTransformation: "transformation",
};
const STABLE_ID = `(?!root(/|$))${STABLE_ID_SEGMENT}(/${STABLE_ID_SEGMENT})*`;
/**
 * Entity references in documents: a Stable ID, a local id "~<n>", and inside Prefabs "root" or a
 * child path and absolute "/<id>" (M04 §5.2), so the pattern accepts every form a document may hold.
 */
const ENTITY_REF_PATTERN = `^(/?${STABLE_ID_SEGMENT}(/${STABLE_ID_SEGMENT})*|~[1-9][0-9]*)$`;

/**
 * JSON Schema 2020-12 of a Fields schema (generalized from tools/style_schema.ts). Rules as there,
 * plus vec2/vec3/quat (objects with required x,y(,z)(,w) numbers, additionalProperties false),
 * entity ({ type: ["string","null"], pattern: Stable ID | local ref }), tick (integer >= -1),
 * string format assetId/stableId (pattern). `authored` excludes runtime fields and makes every
 * field optional (documents are compact); `patch` additionally allows null for optional fields
 * ("unset", §4.2). Object `properties` and every other key are written in canonical key order (§3.3).
 */
export function fieldsJsonSchema(
  fields: Fields,
  options: { readonly doc?: string; readonly authored: boolean; readonly patch?: boolean },
): Record<string, unknown> {
  const schema = objectSchema(fields, options.doc, {
    authored: options.authored,
    patch: options.patch === true,
  }, undefined);
  return canonicalOrder(schema) as Record<string, unknown>;
}

/** `{ description }` from a doc line and a unit, or {}. */
function describe(def: FieldDef, doc = def.doc): JsonSchema {
  const unit = "unit" in def && def.unit !== undefined ? ` Unit: ${def.unit}.` : "";
  const text = `${doc ?? ""}${unit}`.trim();
  return text === "" ? {} : { description: text };
}

/** An object of `fields`; `tag` is a variant tag property written by the caller. */
function objectSchema(
  fields: Fields,
  doc: string | undefined,
  options: SchemaOptions,
  tag: { readonly name: string; readonly value: string } | undefined,
): JsonSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  if (tag !== undefined) {
    properties[tag.name] = { const: tag.value };
    if (!options.patch) required.push(tag.name);
  }
  for (const name of Object.keys(fields)) {
    const def = fields[name];
    if (options.authored && def.runtime === true) continue;
    properties[name] = fieldSchema(def, options);
    if (!options.authored && !options.patch && def.kind !== "optional") required.push(name);
  }
  return {
    type: "object",
    ...(doc === undefined || doc === "" ? {} : { description: doc }),
    properties,
    ...(required.length === 0 ? {} : { required: required.sort(compareKeys) }),
    additionalProperties: false,
  };
}

/** A number with optional bounds. */
function bounded(type: string, min?: number, max?: number): JsonSchema {
  return {
    type,
    ...(min === undefined ? {} : { minimum: min }),
    ...(max === undefined ? {} : { maximum: max }),
  };
}

/** `^(|<rule>)$`: the empty string ("none") or a value following the rule. */
function emptyOr(rule: string): string {
  return `^(|${rule})$`;
}

/** JSON Schema of one field definition. */
function fieldSchema(def: FieldDef, options: SchemaOptions): JsonSchema {
  switch (def.kind) {
    case "number":
    case "integer":
      return { ...bounded(def.kind, def.min, def.max), ...describe(def) };
    case "tick":
      return { ...bounded("integer", -1), ...describe(def) };
    case "boolean":
      return { type: "boolean", ...describe(def) };
    case "string":
      return { type: "string", ...describe(def), ...stringRules(def) };
    case "enum":
      return { ...describe(def), enum: [...def.values] };
    case "literal":
      return { ...describe(def), const: def.value };
    case "hex":
      return { type: "string", ...describe(def), pattern: HEX_PATTERN };
    case "color":
      return { type: "string", ...describe(def), pattern: COLOR_PATTERN };
    case "vec2":
    case "vec3":
    case "quat": {
      const keys = def.kind === "vec2"
        ? ["x", "y"]
        : def.kind === "vec3"
        ? ["x", "y", "z"]
        : ["x", "y", "z", "w"];
      const properties: Record<string, JsonSchema> = {};
      for (const key of keys) properties[key] = { type: "number" };
      return {
        type: "object",
        ...describe(def),
        properties,
        required: keys,
        additionalProperties: false,
      };
    }
    case "range": {
      const item = bounded("number", def.min, def.max);
      return {
        type: "array",
        ...describe(def),
        prefixItems: [item, item],
        minItems: 2,
        maxItems: 2,
      };
    }
    case "entity":
      return {
        type: ["string", "null"],
        ...describe(def),
        pattern: ENTITY_REF_PATTERN,
        maxLength: 513,
      };
    case "list":
      return {
        type: "array",
        ...describe(def),
        items: fieldSchema(def.item, options),
        maxItems: def.maxLength,
      };
    case "object":
      return objectSchema(def.fields, def.doc, options, undefined);
    case "record":
      return recordSchema(def, options);
    case "variant": {
      const cases = Object.keys(def.cases).map((name) =>
        objectSchema(def.cases[name], undefined, options, { name: def.tag, value: name })
      );
      return { ...describe(def), [options.patch ? "anyOf" : "oneOf"]: cases };
    }
    case "optional": {
      const inner = fieldSchema(def.field, options);
      const described = def.doc === undefined
        ? inner
        : { ...inner, ...describe(def.field, def.doc) };
      return options.patch ? { anyOf: [described, { type: "null" }] } : described;
    }
    default:
      return assertNever(def);
  }
}

/** maxLength and the Asset ID / Stable ID patterns of a string field. */
function stringRules(def: Extract<FieldDef, { kind: "string" }>): JsonSchema {
  const rules: JsonSchema = def.maxLength === undefined ? {} : { maxLength: def.maxLength };
  if (def.format === "stableId") rules.pattern = emptyOr(STABLE_ID);
  if (def.format === "assetId") {
    const type = def.assetType ?? "";
    const prefix = type === ""
      ? "(mesh|texture|level|prefab|anim|data|table|recipe|audio|midi|dialogue|transformation)"
      : (Object.hasOwn(ASSET_PREFIXES, type) ? ASSET_PREFIXES[type] : type);
    rules.pattern = emptyOr(`${prefix}\\.${ASSET_NAME}`);
  }
  return rules;
}

function recordSchema(
  def: Extract<FieldDef, { kind: "record" }>,
  options: SchemaOptions,
): JsonSchema {
  const value = fieldSchema(def.value, options);
  if (def.keys === undefined) {
    return { type: "object", ...describe(def), additionalProperties: value };
  }
  const properties: Record<string, JsonSchema> = {};
  for (const key of def.keys) properties[key] = value;
  const required = options.authored || options.patch ? [] : [...def.keys].sort(compareKeys);
  return {
    type: "object",
    ...describe(def),
    properties,
    ...(required.length === 0 ? {} : { required }),
    additionalProperties: false,
  };
}

/** Head keys of canonical documents (the same order as `compareDocumentKeys` in @toyart/assets). */
const HEAD_KEYS: readonly string[] = ["$schema", "type", "formatVersion", "id", "$prefab", "$add"];

/** Canonical document key order (M04 §3.3): head keys, then UTF-16 code units, "$overrides" last. */
function compareKeys(a: string, b: string): number {
  if (a === b) return 0;
  if (a === "$overrides") return 1;
  if (b === "$overrides") return -1;
  const headA = HEAD_KEYS.indexOf(a);
  const headB = HEAD_KEYS.indexOf(b);
  if (headA >= 0 || headB >= 0) {
    if (headA < 0) return 1;
    if (headB < 0) return -1;
    return headA - headB;
  }
  return a < b ? -1 : 1;
}

/** A copy with every object's keys in canonical order (schemas are shallow; recursion is fine). */
function canonicalOrder(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalOrder);
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort(compareKeys)) out[key] = canonicalOrder(value[key]);
  return out;
}
