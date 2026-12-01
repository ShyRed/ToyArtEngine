/**
 * The resolved protocol model: `protocol/schema.ts` with shorthands expanded, limits filled in,
 * struct and enum references by name, and every DSL rule of the M09 contract §3.1 checked.
 * The TS and C# generators, the lock and the fixtures all read this model.
 *
 * @module
 */

import type { Direction, EnumDef, FieldMap, FieldType, MessageDef, StructDef } from "../dsl.ts";

/** The largest integer both sides represent exactly (2^53−1). */
export const MAX_SAFE = Number.MAX_SAFE_INTEGER;

/** Full ranges of the integer kinds. */
export const INT_RANGES = {
  int32: { min: -2147483648, max: 2147483647 },
  uint32: { min: 0, max: 4294967295 },
  int64: { min: -MAX_SAFE, max: MAX_SAFE },
} as const;

/** Defaults of the `"string"` and `"bytes"` shorthands. */
export const DEFAULT_STRING_LENGTH = 256;
export const DEFAULT_BYTES_LENGTH = 4096;

/** A field type with every limit explicit and named types referenced by name. */
export type ResolvedType =
  | { readonly kind: "bool" }
  | { readonly kind: "float32" }
  | { readonly kind: "float64" }
  | {
    readonly kind: "int";
    readonly width: "int32" | "uint32" | "int64";
    readonly min: number;
    readonly max: number;
  }
  | { readonly kind: "string"; readonly maxLength: number }
  | { readonly kind: "bytes"; readonly maxBytes: number }
  | { readonly kind: "array"; readonly item: ResolvedType; readonly maxItems: number }
  | { readonly kind: "optional"; readonly value: ResolvedType }
  | { readonly kind: "enum"; readonly name: string }
  | { readonly kind: "struct"; readonly name: string };

/** One field in wire order. */
export interface ResolvedField {
  readonly name: string;
  readonly type: ResolvedType;
}

/** A resolved enum. */
export interface ResolvedEnum {
  readonly name: string;
  readonly doc: string;
  readonly values: readonly string[];
}

/** A resolved struct. */
export interface ResolvedStruct {
  readonly name: string;
  readonly doc: string;
  readonly fields: readonly ResolvedField[];
}

/** A resolved message. */
export interface ResolvedMessage {
  readonly id: number;
  readonly name: string;
  readonly doc: string;
  readonly direction: Direction;
  readonly fields: readonly ResolvedField[];
}

/** The whole protocol. Enums and structs are in order of first use by the messages. */
export interface ProtocolModel {
  readonly version: number;
  readonly enums: readonly ResolvedEnum[];
  readonly structs: readonly ResolvedStruct[];
  readonly messages: readonly ResolvedMessage[];
}

/** Thrown when the schema breaks a DSL rule; `problems` lists every broken rule. */
export class ProtocolSchemaError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`protocol/schema.ts is invalid:\n${problems.map((p) => `- ${p}`).join("\n")}`);
    this.name = "ProtocolSchemaError";
    this.problems = problems;
  }
}

const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/;
const CAMEL_CASE = /^[a-z][A-Za-z0-9]*$/;
/** C# member names the generated classes already use. */
const RESERVED_MEMBERS = new Set(["MessageId"]);

/** The schema module's exports codegen reads. */
export interface SchemaModule {
  readonly protocolVersion?: unknown;
  readonly messages?: unknown;
  readonly [name: string]: unknown;
}

/** Resolves and validates a schema module (`import * as schema from "../schema.ts"`). */
export function buildModel(schema: SchemaModule): ProtocolModel {
  const problems: string[] = [];
  const version = schema.protocolVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    problems.push("protocolVersion must be an integer >= 1.");
  }
  const messageDefs = Array.isArray(schema.messages) ? (schema.messages as MessageDef[]) : [];
  if (!Array.isArray(schema.messages)) problems.push("schema.ts must export `messages`.");

  const exported = new Set<unknown>(Object.values(schema));
  const enums = new Map<string, { def: EnumDef; resolved: ResolvedEnum }>();
  const structs = new Map<string, { def: StructDef; resolved: ResolvedStruct | null }>();

  const resolveEnum = (def: EnumDef, site: string): void => {
    const known = enums.get(def.name);
    if (known !== undefined) {
      if (known.def !== def) problems.push(`Duplicate enum name ${def.name} (${site}).`);
      return;
    }
    if (!exported.has(def)) problems.push(`Enum ${def.name} (${site}) is not exported.`);
    if (!PASCAL_CASE.test(def.name)) problems.push(`Enum name "${def.name}" must be PascalCase.`);
    if (def.values.length === 0) problems.push(`Enum ${def.name} needs at least one value.`);
    const seen = new Set<string>();
    for (const value of def.values) {
      if (!CAMEL_CASE.test(value)) {
        problems.push(`Enum value ${def.name}.${value} must be camelCase.`);
      }
      if (seen.has(value)) problems.push(`Duplicate enum value ${def.name}.${value}.`);
      seen.add(value);
    }
    enums.set(def.name, {
      def,
      resolved: { name: def.name, doc: def.doc, values: [...def.values] },
    });
  };

  const resolveFields = (owner: string, fields: FieldMap): ResolvedField[] => {
    const out: ResolvedField[] = [];
    for (const [name, type] of Object.entries(fields)) {
      if (!CAMEL_CASE.test(name)) problems.push(`Field ${owner}.${name} must be camelCase.`);
      const pascal = pascalCase(name);
      if (pascal === owner || RESERVED_MEMBERS.has(pascal)) {
        problems.push(`Field ${owner}.${name} clashes with a generated C# member name.`);
      }
      out.push({ name, type: resolveType(type, `${owner}.${name}`, false) });
    }
    return out;
  };

  const resolveStruct = (def: StructDef, site: string): void => {
    const known = structs.get(def.name);
    if (known !== undefined) {
      if (known.def !== def) problems.push(`Duplicate struct name ${def.name} (${site}).`);
      else if (known.resolved === null) problems.push(`Struct ${def.name} contains itself.`);
      return;
    }
    if (!exported.has(def)) problems.push(`Struct ${def.name} (${site}) is not exported.`);
    if (!PASCAL_CASE.test(def.name)) problems.push(`Struct name "${def.name}" must be PascalCase.`);
    const entry: { def: StructDef; resolved: ResolvedStruct | null } = { def, resolved: null };
    structs.set(def.name, entry);
    entry.resolved = { name: def.name, doc: def.doc, fields: resolveFields(def.name, def.fields) };
  };

  const positive = (value: unknown, what: string): number => {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
      problems.push(`${what} must be a positive integer.`);
      return 1;
    }
    return value;
  };

  const resolveType = (type: FieldType, site: string, inArray: boolean): ResolvedType => {
    if (typeof type === "string") {
      switch (type) {
        case "bool":
        case "float32":
        case "float64":
          return { kind: type };
        case "int32":
        case "uint32":
        case "int64":
          return { kind: "int", width: type, ...INT_RANGES[type] };
        case "string":
          return { kind: "string", maxLength: DEFAULT_STRING_LENGTH };
        case "bytes":
          return { kind: "bytes", maxBytes: DEFAULT_BYTES_LENGTH };
        default:
          problems.push(`${site}: unknown type "${String(type)}".`);
          return { kind: "bool" };
      }
    }
    switch (type.kind) {
      case "int32":
      case "uint32":
      case "int64": {
        const range = INT_RANGES[type.kind];
        const min = type.min ?? range.min;
        const max = type.max ?? range.max;
        if (
          !Number.isInteger(min) || !Number.isInteger(max) || min < range.min || max > range.max
        ) {
          problems.push(`${site}: limits must be integers within the ${type.kind} range.`);
        } else if (min > max) {
          problems.push(`${site}: min ${min} is greater than max ${max}.`);
        }
        return { kind: "int", width: type.kind, min, max };
      }
      case "string":
        return { kind: "string", maxLength: positive(type.maxLength, `${site} maxLength`) };
      case "bytes":
        return { kind: "bytes", maxBytes: positive(type.maxBytes, `${site} maxBytes`) };
      case "array":
        return {
          kind: "array",
          item: resolveType(type.item, `${site}[]`, true),
          maxItems: positive(type.maxItems, `${site} maxItems`),
        };
      case "optional": {
        if (inArray) problems.push(`${site}: arrays of optional are not allowed.`);
        if (typeof type.value !== "string" && type.value.kind === "optional") {
          problems.push(`${site}: optional may not wrap optional.`);
        }
        return { kind: "optional", value: resolveType(type.value, site, false) };
      }
      case "enum":
        resolveEnum(type, site);
        return { kind: "enum", name: type.name };
      case "struct":
        resolveStruct(type, site);
        return { kind: "struct", name: type.name };
      default:
        problems.push(`${site}: unknown type.`);
        return { kind: "bool" };
    }
  };

  const ids = new Set<number>();
  const names = new Set<string>();
  const messages: ResolvedMessage[] = [];
  for (const def of messageDefs) {
    if (!Number.isInteger(def.id) || def.id < 1 || def.id > 9999) {
      problems.push(`Message ${def.name}: id ${def.id} must be an integer in 1..9999.`);
    }
    if (!PASCAL_CASE.test(def.name)) {
      problems.push(`Message name "${def.name}" must be PascalCase.`);
    }
    if (ids.has(def.id)) problems.push(`Duplicate message id ${def.id} (${def.name}).`);
    if (names.has(def.name)) problems.push(`Duplicate message name ${def.name}.`);
    if (def.direction !== "toServer" && def.direction !== "toClient") {
      problems.push(`Message ${def.name}: direction must be "toServer" or "toClient".`);
    }
    ids.add(def.id);
    names.add(def.name);
    messages.push({
      id: def.id,
      name: def.name,
      doc: def.doc,
      direction: def.direction,
      fields: resolveFields(def.name, def.fields),
    });
  }

  // Exported enums and structs no message uses are part of the protocol too.
  for (const [key, value] of Object.entries(schema).sort(([a], [b]) => a.localeCompare(b))) {
    if (isDef(value, "enum")) resolveEnum(value as EnumDef, `export ${key}`);
    if (isDef(value, "struct")) resolveStruct(value as StructDef, `export ${key}`);
  }
  for (const name of structs.keys()) {
    if (enums.has(name) || names.has(name)) problems.push(`Type name ${name} is used twice.`);
  }
  for (const name of enums.keys()) {
    if (names.has(name)) problems.push(`Type name ${name} is used twice.`);
  }

  if (problems.length > 0) throw new ProtocolSchemaError(problems);
  return {
    version: version as number,
    enums: [...enums.values()].map((entry) => entry.resolved),
    structs: [...structs.values()].map((entry) => entry.resolved as ResolvedStruct),
    messages,
  };
}

function isDef(value: unknown, kind: "enum" | "struct"): boolean {
  return typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === kind;
}

/** `camelCase` → `PascalCase`. */
export function pascalCase(name: string): string {
  return name.length === 0 ? name : name[0].toUpperCase() + name.slice(1);
}

/** The canonical type of a field without limits (the lock compares these). */
export function canonicalType(type: ResolvedType): string {
  switch (type.kind) {
    case "int":
      return type.width;
    case "array":
      return `array<${canonicalType(type.item)}>`;
    case "optional":
      return `optional<${canonicalType(type.value)}>`;
    case "enum":
      return `enum:${type.name}`;
    case "struct":
      return `struct:${type.name}`;
    default:
      return type.kind;
  }
}

/** The canonical type with its limits (part of the schema hash). */
export function describeType(type: ResolvedType): string {
  switch (type.kind) {
    case "int":
      return `${type.width}[${type.min}..${type.max}]`;
    case "string":
      return `string(${type.maxLength})`;
    case "bytes":
      return `bytes(${type.maxBytes})`;
    case "array":
      return `array<${describeType(type.item)}>(${type.maxItems})`;
    case "optional":
      return `optional<${describeType(type.value)}>`;
    default:
      return canonicalType(type);
  }
}

/** Looks up a struct by name (the model guarantees it exists). */
export function structOf(model: ProtocolModel, name: string): ResolvedStruct {
  const found = model.structs.find((s) => s.name === name);
  if (found === undefined) throw new Error(`Unknown struct ${name}.`);
  return found;
}

/** Looks up an enum by name (the model guarantees it exists). */
export function enumOf(model: ProtocolModel, name: string): ResolvedEnum {
  const found = model.enums.find((e) => e.name === name);
  if (found === undefined) throw new Error(`Unknown enum ${name}.`);
  return found;
}

/** The canonical schema description the schema hash is taken over. */
export function canonicalDescription(model: ProtocolModel): string {
  const fields = (list: readonly ResolvedField[]) =>
    list.map((f) => [f.name, describeType(f.type)]);
  return JSON.stringify({
    protocolVersion: model.version,
    enums: model.enums.map((e) => [e.name, e.values]),
    structs: model.structs.map((s) => [s.name, fields(s.fields)]),
    messages: model.messages.map((m) => [m.id, m.name, m.direction, fields(m.fields)]),
  });
}

/** First 16 hex chars of SHA-256 over {@link canonicalDescription}. */
export async function schemaHash(model: ProtocolModel): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonicalDescription(model)),
  );
  return Array.from(new Uint8Array(digest).subarray(0, 8), (b) => b.toString(16).padStart(2, "0"))
    .join("");
}
