/**
 * The resolved protocol model: a schema module with shorthands expanded, limits filled in, struct
 * and enum references by name, and every DSL rule of the M09 contract §3.1 and the M10 contract
 * §4.1 checked. The engine generators, the Game generators, the locks and the fixtures all read
 * this model.
 *
 * @module
 */

import type {
  CriticalDataDef,
  DataTableDef,
  Direction,
  EntityMessageDef,
  EnumDef,
  FieldMap,
  FieldType,
  GameActionDef,
  GameEventDef,
  MessageDef,
  ServerComponentDef,
  StructDef,
} from "../mod.ts";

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

/** Tag ranges (M10 §1 inv. 2): engine schema 1–9999, Game schemas 10000–2147483647. */
export const TAG_RANGES = {
  engine: { min: 1, max: 9999 },
  game: { min: 10000, max: 2147483647 },
} as const;

/** Critical Data tags of the engine schema (M12 §3.2); Game schemas use the Game range. */
export const ENGINE_CRITICAL_DATA_TAGS = { min: 200, max: 299 } as const;

/** Which schema a model is built from: the engine's (messages allowed) or a Game's. */
export type SchemaTarget = "engine" | "game";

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

/** A resolved struct (also a Game payload: `<Name>Request`, `<Name>Event`, …). */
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

/** One declared Game error. */
export interface ResolvedGameError {
  /** camelCase name. */
  readonly name: string;
  readonly code: string;
  readonly key: string;
}

/** A resolved Game Action. */
export interface ResolvedAction {
  readonly tag: number;
  readonly name: string;
  readonly doc: string;
  readonly request: ResolvedStruct;
  readonly result: ResolvedStruct;
  readonly errors: readonly ResolvedGameError[];
}

/** A resolved Game event or Entity message. */
export interface ResolvedPayloadItem {
  readonly tag: number;
  readonly name: string;
  readonly doc: string;
  readonly payload: ResolvedStruct;
}

/** A resolved data table. */
export interface ResolvedTable {
  readonly name: string;
  readonly doc: string;
  /** The row struct's name (in `structs`). */
  readonly row: string;
  readonly key: string;
  readonly assetId: string;
}

/** A resolved server-visible Component. */
export interface ResolvedServerComponent {
  /** The Component name. */
  readonly name: string;
  readonly doc: string;
  /** PascalCase base of the generated names: `<Base>Component` (descriptor), `<Base>ComponentData` (type). */
  readonly typeBase: string;
  readonly fields: readonly ResolvedField[];
}

/** The whole protocol. Enums and structs are in order of first use by the messages. */
export interface ProtocolModel {
  readonly version: number;
  readonly enums: readonly ResolvedEnum[];
  readonly structs: readonly ResolvedStruct[];
  readonly messages: readonly ResolvedMessage[];
  /** Game Actions by tag order of declaration. */
  readonly actions: readonly ResolvedAction[];
  readonly events: readonly ResolvedPayloadItem[];
  readonly entityMessages: readonly ResolvedPayloadItem[];
  /** Critical Data payload types by tag; each payload struct is also in `structs` (M12 §3). */
  readonly criticalData: readonly ResolvedPayloadItem[];
  readonly tables: readonly ResolvedTable[];
  readonly serverComponents: readonly ResolvedServerComponent[];
}

/** Thrown when the schema breaks a DSL rule; `problems` lists every broken rule. */
export class ProtocolSchemaError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`The protocol schema is invalid:\n${problems.map((p) => `- ${p}`).join("\n")}`);
    this.name = "ProtocolSchemaError";
    this.problems = problems;
  }
}

const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/;
const CAMEL_CASE = /^[a-z][A-Za-z0-9]*$/;
const TABLE_ASSET_ID = /^table\.[a-z0-9]+(-[a-z0-9]+)*$/;
/** C# member names the generated classes already use. */
const RESERVED_MEMBERS = new Set(["MessageId"]);
/** The longest Game error code and String Table key (the `GameError` struct's limits). */
const MAX_ERROR_CODE = 16;
const MAX_ERROR_KEY = 128;

/** The schema module's exports codegen reads. */
export interface SchemaModule {
  readonly protocolVersion?: unknown;
  readonly messages?: unknown;
  readonly [name: string]: unknown;
}

/**
 * Resolves and validates a schema module (`import * as schema from "./schema.ts"`). The engine
 * schema must export `messages`; a Game schema may not declare any.
 */
export function buildModel(schema: SchemaModule, target: SchemaTarget = "engine"): ProtocolModel {
  return new ModelBuilder(schema, target).build();
}

class ModelBuilder {
  readonly #schema: SchemaModule;
  readonly #target: SchemaTarget;
  readonly #problems: string[] = [];
  readonly #exported: Set<unknown>;
  readonly #enums = new Map<string, { def: EnumDef; resolved: ResolvedEnum }>();
  readonly #structs = new Map<string, { def: StructDef; resolved: ResolvedStruct | null }>();
  /** Every type name a generated file declares besides enums and structs (messages, payloads). */
  readonly #otherTypeNames = new Set<string>();
  readonly #tags = new Map<number, string>();

  constructor(schema: SchemaModule, target: SchemaTarget) {
    this.#schema = schema;
    this.#target = target;
    this.#exported = new Set<unknown>(Object.values(schema));
  }

  build(): ProtocolModel {
    const problems = this.#problems;
    const schema = this.#schema;
    const version = schema.protocolVersion;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
      problems.push("protocolVersion must be an integer >= 1.");
    }

    const messages = this.#messages();
    // Exported items in name order, so the output does not depend on the module's export order.
    const exports = Object.entries(schema).sort(([a], [b]) => a.localeCompare(b));
    const actions: ResolvedAction[] = [];
    const events: ResolvedPayloadItem[] = [];
    const entityMessages: ResolvedPayloadItem[] = [];
    const criticalData: ResolvedPayloadItem[] = [];
    const tables: ResolvedTable[] = [];
    const serverComponents: ResolvedServerComponent[] = [];
    for (const [key, value] of exports) {
      switch (kindOf(value)) {
        case "message":
          if (this.#target === "game") {
            problems.push(`export ${key}: message(...) is not allowed in a Game schema.`);
          }
          break;
        case "gameAction":
          actions.push(this.#action(value as GameActionDef));
          break;
        case "gameEvent":
          events.push(this.#payloadItem(value as GameEventDef, "event"));
          break;
        case "entityMessage":
          entityMessages.push(this.#payloadItem(value as EntityMessageDef, "Entity message"));
          break;
        case "criticalData":
          criticalData.push(this.#criticalData(value as CriticalDataDef));
          break;
        case "dataTable":
          tables.push(this.#table(value as DataTableDef));
          break;
        case "serverComponent":
          serverComponents.push(this.#serverComponent(value as ServerComponentDef));
          break;
      }
    }
    // Exported enums and structs nothing uses are part of the protocol too.
    for (const [key, value] of exports) {
      if (kindOf(value) === "enum") this.#resolveEnum(value as EnumDef, `export ${key}`);
      if (kindOf(value) === "struct") this.#resolveStruct(value as StructDef, `export ${key}`);
    }
    this.#checkTypeNames(messages);

    if (problems.length > 0) throw new ProtocolSchemaError(problems);
    const byTag = <T extends { readonly tag: number }>(items: T[]) =>
      items.sort((a, b) => a.tag - b.tag);
    return {
      version: version as number,
      enums: [...this.#enums.values()].map((entry) => entry.resolved),
      structs: [...this.#structs.values()].map((entry) => entry.resolved as ResolvedStruct),
      messages,
      actions: byTag(actions),
      events: byTag(events),
      entityMessages: byTag(entityMessages),
      criticalData: byTag(criticalData),
      tables: tables.sort((a, b) => a.name.localeCompare(b.name)),
      serverComponents: serverComponents.sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  #messages(): ResolvedMessage[] {
    const schema = this.#schema;
    const problems = this.#problems;
    if (this.#target === "game") {
      if (schema.messages !== undefined) {
        problems.push("A Game schema may not export `messages` (message(...) is engine-only).");
      }
      return [];
    }
    if (!Array.isArray(schema.messages)) problems.push("schema.ts must export `messages`.");
    const defs = Array.isArray(schema.messages) ? (schema.messages as MessageDef[]) : [];
    const ids = new Set<number>();
    const names = new Set<string>();
    const messages: ResolvedMessage[] = [];
    for (const def of defs) {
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
      this.#otherTypeNames.add(def.name);
      messages.push({
        id: def.id,
        name: def.name,
        doc: def.doc,
        direction: def.direction,
        fields: this.#fields(def.name, def.fields),
      });
    }
    return messages;
  }

  // ---- Game items --------------------------------------------------------------------------------

  #tag(
    tag: number,
    name: string,
    range: { readonly min: number; readonly max: number } = TAG_RANGES[this.#target],
  ): void {
    if (!Number.isInteger(tag) || tag < range.min || tag > range.max) {
      this.#problems.push(
        `${name}: tag ${tag} must be an integer in ${range.min}..${range.max} (${this.#target} schema).`,
      );
    }
    const other = this.#tags.get(tag);
    if (other !== undefined) this.#problems.push(`Duplicate tag ${tag} (${other} and ${name}).`);
    this.#tags.set(tag, name);
  }

  #itemName(name: string, what: string): void {
    if (!PASCAL_CASE.test(name)) this.#problems.push(`${what} name "${name}" must be PascalCase.`);
    this.#otherTypeNames.add(name);
  }

  #action(def: GameActionDef): ResolvedAction {
    this.#itemName(def.name, "Game Action");
    this.#tag(def.tag, def.name);
    const errors: ResolvedGameError[] = [];
    for (const [name, error] of Object.entries(def.errors ?? {})) {
      const site = `Game Action ${def.name} error ${name}`;
      if (!CAMEL_CASE.test(name)) this.#problems.push(`${site}: the name must be camelCase.`);
      if (typeof error?.code !== "string" || error.code.length === 0) {
        this.#problems.push(`${site}: code must be a non-empty string.`);
      } else if (error.code.length > MAX_ERROR_CODE) {
        this.#problems.push(`${site}: code "${error.code}" is longer than ${MAX_ERROR_CODE}.`);
      }
      if (typeof error?.key !== "string" || error.key.length === 0) {
        this.#problems.push(`${site}: key must be a non-empty string.`);
      } else if (error.key.length > MAX_ERROR_KEY) {
        this.#problems.push(`${site}: key is longer than ${MAX_ERROR_KEY} characters.`);
      }
      errors.push({ name, code: String(error?.code ?? ""), key: String(error?.key ?? "") });
    }
    return {
      tag: def.tag,
      name: def.name,
      doc: def.doc,
      request: this.#payload(def.request),
      result: this.#payload(def.result),
      errors,
    };
  }

  #payloadItem(def: GameEventDef | EntityMessageDef, what: string): ResolvedPayloadItem {
    this.#itemName(def.name, what);
    this.#tag(def.tag, def.name);
    return { tag: def.tag, name: def.name, doc: def.doc, payload: this.#payload(def.payload) };
  }

  /**
   * A Critical Data payload type: its struct (named like the item) joins the schema's structs, so
   * it gets the full struct treatment (types, codecs, JSON) without being exported on its own.
   */
  #criticalData(def: CriticalDataDef): ResolvedPayloadItem {
    const range = this.#target === "engine" ? ENGINE_CRITICAL_DATA_TAGS : TAG_RANGES.game;
    this.#tag(def.tag, def.name, range);
    if (def.payload?.kind !== "struct" || def.payload.name !== def.name) {
      this.#problems.push(
        `Critical Data ${def.name}: the payload must be a struct named ${def.name}.`,
      );
    } else {
      this.#resolveStruct(def.payload, `Critical Data ${def.name}`, true);
    }
    const payload = this.#structs.get(def.name)?.resolved ??
      { name: def.name, doc: def.doc, fields: [] };
    return { tag: def.tag, name: def.name, doc: def.doc, payload };
  }

  /** A payload struct: owned by its item, so it need not be exported. */
  #payload(def: StructDef): ResolvedStruct {
    this.#otherTypeNames.add(def.name);
    return { name: def.name, doc: def.doc, fields: this.#fields(def.name, def.fields) };
  }

  #table(def: DataTableDef): ResolvedTable {
    const site = `Data table ${def.name}`;
    if (!CAMEL_CASE.test(def.name)) this.#problems.push(`${site}: the name must be camelCase.`);
    if (def.row?.kind !== "struct") {
      this.#problems.push(`${site}: row must be a struct.`);
    } else {
      this.#resolveStruct(def.row, site);
      const keyType = def.row.fields[def.key];
      const isString = keyType === "string" ||
        (typeof keyType === "object" && keyType.kind === "string");
      if (!isString) {
        this.#problems.push(`${site}: key "${def.key}" must be a string field of ${def.row.name}.`);
      }
    }
    if (!TABLE_ASSET_ID.test(def.assetId)) {
      this.#problems.push(`${site}: assetId "${def.assetId}" must be "table.<kebab-name>".`);
    }
    this.#otherTypeNames.add(`${pascalCase(def.name)}Table`);
    return {
      name: def.name,
      doc: def.doc,
      row: def.row?.name ?? "",
      key: def.key,
      assetId: def.assetId,
    };
  }

  #serverComponent(def: ServerComponentDef): ResolvedServerComponent {
    const site = `Server Component ${def.name}`;
    if (!CAMEL_CASE.test(def.name)) this.#problems.push(`${site}: the name must be camelCase.`);
    const typeBase = pascalCase(def.name);
    this.#otherTypeNames.add(`${typeBase}Component`);
    this.#otherTypeNames.add(`${typeBase}ComponentData`);
    const fields = this.#fields(`${typeBase}ComponentData`, def.fields);
    for (const field of fields) {
      const inner = field.type.kind === "optional" ? field.type.value : field.type;
      if (!["bool", "int", "float32", "float64", "string"].includes(inner.kind)) {
        this.#problems.push(
          `${site}.${field.name}: only bool, integers, floats, strings and optionals of those are readable from a blob.`,
        );
      }
    }
    return { name: def.name, doc: def.doc, typeBase, fields };
  }

  // ---- Types ---------------------------------------------------------------------------------

  #resolveEnum(def: EnumDef, site: string): void {
    const problems = this.#problems;
    const known = this.#enums.get(def.name);
    if (known !== undefined) {
      if (known.def !== def) problems.push(`Duplicate enum name ${def.name} (${site}).`);
      return;
    }
    if (!this.#exported.has(def)) problems.push(`Enum ${def.name} (${site}) is not exported.`);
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
    this.#enums.set(def.name, {
      def,
      resolved: { name: def.name, doc: def.doc, values: [...def.values] },
    });
  }

  #fields(owner: string, fields: FieldMap): ResolvedField[] {
    const out: ResolvedField[] = [];
    for (const [name, type] of Object.entries(fields)) {
      if (!CAMEL_CASE.test(name)) this.#problems.push(`Field ${owner}.${name} must be camelCase.`);
      const pascal = pascalCase(name);
      if (pascal === owner || RESERVED_MEMBERS.has(pascal)) {
        this.#problems.push(`Field ${owner}.${name} clashes with a generated C# member name.`);
      }
      out.push({ name, type: this.#type(type, `${owner}.${name}`, false) });
    }
    return out;
  }

  #resolveStruct(def: StructDef, site: string, owned = false): void {
    const problems = this.#problems;
    const known = this.#structs.get(def.name);
    if (known !== undefined) {
      if (known.def !== def) problems.push(`Duplicate struct name ${def.name} (${site}).`);
      else if (known.resolved === null) problems.push(`Struct ${def.name} contains itself.`);
      return;
    }
    if (!owned && !this.#exported.has(def)) {
      problems.push(`Struct ${def.name} (${site}) is not exported.`);
    }
    if (!PASCAL_CASE.test(def.name)) problems.push(`Struct name "${def.name}" must be PascalCase.`);
    const entry: { def: StructDef; resolved: ResolvedStruct | null } = { def, resolved: null };
    this.#structs.set(def.name, entry);
    entry.resolved = { name: def.name, doc: def.doc, fields: this.#fields(def.name, def.fields) };
  }

  #positive(value: unknown, what: string): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
      this.#problems.push(`${what} must be a positive integer.`);
      return 1;
    }
    return value;
  }

  #type(type: FieldType, site: string, inArray: boolean): ResolvedType {
    const problems = this.#problems;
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
    switch (type?.kind) {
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
        return { kind: "string", maxLength: this.#positive(type.maxLength, `${site} maxLength`) };
      case "bytes":
        return { kind: "bytes", maxBytes: this.#positive(type.maxBytes, `${site} maxBytes`) };
      case "array":
        return {
          kind: "array",
          item: this.#type(type.item, `${site}[]`, true),
          maxItems: this.#positive(type.maxItems, `${site} maxItems`),
        };
      case "optional": {
        if (inArray) problems.push(`${site}: arrays of optional are not allowed.`);
        if (typeof type.value !== "string" && type.value.kind === "optional") {
          problems.push(`${site}: optional may not wrap optional.`);
        }
        return { kind: "optional", value: this.#type(type.value, site, false) };
      }
      case "enum":
        this.#resolveEnum(type, site);
        return { kind: "enum", name: type.name };
      case "struct":
        this.#resolveStruct(type, site);
        return { kind: "struct", name: type.name };
      default:
        problems.push(`${site}: unknown type.`);
        return { kind: "bool" };
    }
  }

  #checkTypeNames(messages: readonly ResolvedMessage[]): void {
    const problems = this.#problems;
    const seen = new Set<string>(messages.map((m) => m.name));
    for (const name of this.#structs.keys()) {
      if (this.#enums.has(name) || this.#otherTypeNames.has(name) || seen.has(name)) {
        problems.push(`Type name ${name} is used twice.`);
      }
    }
    for (const name of this.#enums.keys()) {
      if (this.#otherTypeNames.has(name)) problems.push(`Type name ${name} is used twice.`);
    }
  }
}

/** The DSL kind of an exported value, or undefined for anything else. */
function kindOf(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const kind = (value as { kind?: unknown }).kind;
  return typeof kind === "string" ? kind : undefined;
}

/** `camelCase` → `PascalCase`. */
export function pascalCase(name: string): string {
  return name.length === 0 ? name : name[0].toUpperCase() + name.slice(1);
}

/** `PascalCase` → `camelCase`. */
export function lowerFirst(name: string): string {
  return name.length === 0 ? name : name[0].toLowerCase() + name.slice(1);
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

/** Every payload struct of the model's Game items (requests, results, events, Entity messages). */
export function payloadStructs(model: ProtocolModel): ResolvedStruct[] {
  return [
    ...model.actions.flatMap((a) => [a.request, a.result]),
    ...model.events.map((e) => e.payload),
    ...model.entityMessages.map((m) => m.payload),
  ];
}

/** The canonical schema description the schema hash is taken over. */
export function canonicalDescription(model: ProtocolModel): string {
  const fields = (list: readonly ResolvedField[]) =>
    list.map((f) => [f.name, describeType(f.type)]);
  const description: Record<string, unknown> = {
    protocolVersion: model.version,
    enums: model.enums.map((e) => [e.name, e.values]),
    structs: model.structs.map((s) => [s.name, fields(s.fields)]),
    messages: model.messages.map((m) => [m.id, m.name, m.direction, fields(m.fields)]),
  };
  // Game items join the description only when present, so a schema without any keeps its hash.
  if (model.actions.length > 0) {
    description.actions = model.actions.map((a) => [
      a.tag,
      a.name,
      fields(a.request.fields),
      fields(a.result.fields),
    ]);
  }
  if (model.events.length > 0) {
    description.events = model.events.map((e) => [e.tag, e.name, fields(e.payload.fields)]);
  }
  if (model.entityMessages.length > 0) {
    description.entityMessages = model.entityMessages.map((m) => [
      m.tag,
      m.name,
      fields(m.payload.fields),
    ]);
  }
  if (model.criticalData.length > 0) {
    description.criticalData = model.criticalData.map((c) => [c.tag, c.name]);
  }
  if (model.tables.length > 0) {
    description.tables = model.tables.map((t) => [t.name, t.row, t.key, t.assetId]);
  }
  if (model.serverComponents.length > 0) {
    description.serverComponents = model.serverComponents.map((c) => [c.name, fields(c.fields)]);
  }
  return JSON.stringify(description);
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
