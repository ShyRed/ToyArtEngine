/**
 * @toyart/protocol: the protocol DSL (M09 contract §3.1, M10 contract §4.1). The engine's
 * `protocol/schema.ts` and every Game's own `protocol/schema.ts` declare their enums, structs,
 * messages (engine only), Game Actions, events, Entity messages, Critical Data payloads, data
 * tables and server-visible Components with these builders; the engine codegen (`protocol/codegen.ts`) and the Game codegen
 * (`codegen.ts` of this package, CLI `game_codegen.ts`) read the declarations and write the TS and
 * C# code, the lock and the fixtures.
 *
 * Wire mapping: messages, structs and payloads are MessagePack arrays in field order; enums are
 * integers (the member index); an absent `optional` is `nil`; scalars are their MessagePack types.
 * Game payloads travel as the `payload` bytes of the engine envelopes `GameAction`,
 * `GameActionResult`, `GameEvent`, `EntityMessage` and `EntityMessageDelivery` (ADR 0072).
 *
 * Imports only `@toyart/core`.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Package info: name, version and the engine packages it depends on. */
export const protocolInfo: PackageInfo = {
  name: "@toyart/protocol",
  version: "0.0.0",
  dependsOn: ["@toyart/core"],
};

/** Scalar shorthands, accepted wherever a FieldType is (the default limits apply). */
export type ScalarName =
  | "bool"
  | "int32"
  | "uint32"
  | "int64"
  | "float32"
  | "float64"
  | "string"
  | "bytes";

/** Any field type: a scalar shorthand, a limited scalar, an array, an optional, an enum or a struct. */
export type FieldType =
  | ScalarName
  | IntType
  | StringType
  | BytesType
  | ArrayType
  | OptionalType
  | EnumDef
  | StructDef;

/** An integer with optional inclusive limits (within its type's range). */
export interface IntType {
  readonly kind: "int32" | "uint32" | "int64";
  readonly min?: number;
  readonly max?: number;
}

/** A string of at most `maxLength` UTF-16 code units. */
export interface StringType {
  readonly kind: "string";
  readonly maxLength: number;
}

/** A byte string of at most `maxBytes` bytes. */
export interface BytesType {
  readonly kind: "bytes";
  readonly maxBytes: number;
}

/** An array of at most `maxItems` items of one type (never of `optional`). */
export interface ArrayType {
  readonly kind: "array";
  readonly item: FieldType;
  readonly maxItems: number;
}

/** A value that may be absent (`null` in TS, `nil` on the wire). Never wraps another optional. */
export interface OptionalType {
  readonly kind: "optional";
  readonly value: FieldType;
}

/** Ordered map of camelCase field name to type. Order is the wire layout. */
export type FieldMap = Readonly<Record<string, FieldType>>;

/** An enum: an integer on the wire (the member's index), a string-literal union in TS. */
export interface EnumDef {
  readonly kind: "enum";
  /** PascalCase. */
  readonly name: string;
  readonly doc: string;
  /** camelCase member names; the wire value is the index. Append only. */
  readonly values: readonly string[];
}

/** A struct: a MessagePack array of its fields, an interface in TS, a class in C#. */
export interface StructDef {
  readonly kind: "struct";
  /** PascalCase. */
  readonly name: string;
  readonly doc: string;
  readonly fields: FieldMap;
}

/** Who sends a message. */
export type Direction = "toServer" | "toClient";

/** One engine message: `[id, [fields…]]` on the wire. Refused in a Game schema (TAE8202). */
export interface MessageDef {
  readonly kind: "message";
  /** 1..9999 (engine range). */
  readonly id: number;
  /** PascalCase. */
  readonly name: string;
  readonly doc: string;
  readonly direction: Direction;
  readonly fields: FieldMap;
}

/** A Game error a Rule Handler answers with: a stable code and a String Table key. */
export interface GameErrorDef {
  /** At most 16 characters, e.g. "TOY1001". */
  readonly code: string;
  /** At most 128 characters, e.g. "game.errors.notInReach". */
  readonly key: string;
}

/** A Game Action: a request a client sends and a Rule Handler answers with a result or an error. */
export interface GameActionDef {
  readonly kind: "gameAction";
  /** Engine 1..9999, Game ≥ 10000; unique across the schema's actions, events and Entity messages. */
  readonly tag: number;
  /** PascalCase. */
  readonly name: string;
  readonly doc: string;
  /** Named `<Name>Request`. */
  readonly request: StructDef;
  /** Named `<Name>Result`. */
  readonly result: StructDef;
  /** The errors its handler may answer with, by camelCase name. */
  readonly errors: Readonly<Record<string, GameErrorDef>>;
}

/** A Game event: a server push to one or every member of a Room. */
export interface GameEventDef {
  readonly kind: "gameEvent";
  readonly tag: number;
  /** PascalCase. */
  readonly name: string;
  readonly doc: string;
  /** Named `<Name>Event`. */
  readonly payload: StructDef;
}

/** An Entity message: client → server → whoever owns the Entity (NET-26). */
export interface EntityMessageDef {
  readonly kind: "entityMessage";
  readonly tag: number;
  /** PascalCase. */
  readonly name: string;
  readonly doc: string;
  /** Named `<Name>Message`. */
  readonly payload: StructDef;
}

/**
 * A Critical Data payload type (M12 contract §3.1, §3.3): the output of a Critical Generator (C#),
 * carried as tagged bytes in `CriticalData` and decoded by clients.
 */
export interface CriticalDataDef {
  readonly kind: "criticalData";
  /** Engine 200..299, Game ≥ 10000; shares the tag space with Game Actions, events and Entity messages. */
  readonly tag: number;
  /** PascalCase. */
  readonly name: string;
  readonly doc: string;
  /** Named `<Name>`; a struct of the schema like any exported one (records in C#, interfaces in TS). */
  readonly payload: StructDef;
}

/** A data table: a Data Document of rows both the client and the server read (AST-17). */
export interface DataTableDef {
  readonly kind: "dataTable";
  /** camelCase table name. */
  readonly name: string;
  readonly doc: string;
  /** An exported struct. */
  readonly row: StructDef;
  /** A string field of `row` that identifies a row. */
  readonly key: string;
  /** "table.<kebab-name>" unless given. */
  readonly assetId: string;
}

/** A Component the server reads from the blob a client sends for it (save-purpose `encodeValue` form). */
export interface ServerComponentDef {
  readonly kind: "serverComponent";
  /** The Component name (camelCase, as registered on the client). */
  readonly name: string;
  readonly doc: string;
  /** Scalars, strings and optionals of those only. */
  readonly fields: FieldMap;
}

/** Builders for limited scalars, arrays and optionals. */
export const t: {
  /** A signed 32-bit integer, optionally limited. */
  int32(limits?: { min?: number; max?: number }): IntType;
  /** An unsigned 32-bit integer, optionally limited. */
  uint32(limits?: { min?: number; max?: number }): IntType;
  /** A 64-bit integer within the safe-integer range ±2^53−1, optionally limited. */
  int64(limits?: { min?: number; max?: number }): IntType;
  /** A string of at most `maxLength` UTF-16 code units. */
  string(maxLength: number): StringType;
  /** Bytes, at most `maxBytes`. */
  bytes(maxBytes: number): BytesType;
  /** An array of at most `maxItems` items. */
  array(item: FieldType, maxItems: number): ArrayType;
  /** A value that may be absent. */
  optional(value: FieldType): OptionalType;
} = {
  int32: (limits) => ({ kind: "int32", ...limits }),
  uint32: (limits) => ({ kind: "uint32", ...limits }),
  int64: (limits) => ({ kind: "int64", ...limits }),
  string: (maxLength) => ({ kind: "string", maxLength }),
  bytes: (maxBytes) => ({ kind: "bytes", maxBytes }),
  array: (item, maxItems) => ({ kind: "array", item, maxItems }),
  optional: (value) => ({ kind: "optional", value }),
};

/** Declares an enum. Members are camelCase; append new members only. */
export function enumType(name: string, doc: string, values: readonly string[]): EnumDef {
  return { kind: "enum", name, doc, values };
}

/** Declares a struct. Field order is the wire order; append new fields only. */
export function struct(name: string, doc: string, fields: FieldMap): StructDef {
  return { kind: "struct", name, doc, fields };
}

/**
 * Declares an engine message. Ids are stable; field order is the wire order; append new fields
 * only. Game schemas may not declare messages (TAE8202): they use Game Actions, events and Entity
 * messages, which travel inside engine envelopes.
 */
export function message(
  id: number,
  name: string,
  doc: string,
  direction: Direction,
  fields: FieldMap,
): MessageDef {
  return { kind: "message", id, name, doc, direction, fields };
}

/**
 * Declares a Game Action. The request and result become structs named `<Name>Request` and
 * `<Name>Result`; `errors` names the coded, localizable errors its Rule Handler may answer with.
 */
export function gameAction(tag: number, name: string, doc: string, spec: {
  readonly request: FieldMap;
  readonly result: FieldMap;
  readonly errors?: Readonly<Record<string, GameErrorDef>>;
}): GameActionDef {
  return {
    kind: "gameAction",
    tag,
    name,
    doc,
    request: struct(`${name}Request`, `The request of the Game Action ${name}.`, spec.request),
    result: struct(`${name}Result`, `The result of the Game Action ${name}.`, spec.result),
    errors: spec.errors ?? {},
  };
}

/** Declares a Game event; its payload becomes a struct named `<Name>Event`. */
export function gameEvent(tag: number, name: string, doc: string, fields: FieldMap): GameEventDef {
  return {
    kind: "gameEvent",
    tag,
    name,
    doc,
    payload: struct(`${name}Event`, `The payload of the Game event ${name}.`, fields),
  };
}

/** Declares an Entity message; its payload becomes a struct named `<Name>Message`. */
export function entityMessage(
  tag: number,
  name: string,
  doc: string,
  fields: FieldMap,
): EntityMessageDef {
  return {
    kind: "entityMessage",
    tag,
    name,
    doc,
    payload: struct(`${name}Message`, `The payload of the Entity message ${name}.`, fields),
  };
}

/**
 * A Critical Data payload type produced by a Game's own Critical Generator (C#) and decoded by
 * its clients. Tag ≥ 10000 in a Game schema, 200–299 in the engine schema. The payload struct is
 * named `name` itself (e.g. `TerrainData`).
 */
export function criticalData(
  tag: number,
  name: string,
  doc: string,
  fields: FieldMap,
): CriticalDataDef {
  return { kind: "criticalData", tag, name, doc, payload: struct(name, doc, fields) };
}

/**
 * Declares a data table of `row` structs keyed by the string field `options.key`. Its file is the
 * Data Document `content/tables/<kebab-name>.table.json`, Asset ID `table.<kebab-name>` unless
 * `options.assetId` names another.
 */
export function dataTable(
  name: string,
  doc: string,
  row: StructDef,
  options: { readonly key: string; readonly assetId?: string },
): DataTableDef {
  return {
    kind: "dataTable",
    name,
    doc,
    row,
    key: options.key,
    assetId: options.assetId ?? `table.${kebabCase(name)}`,
  };
}

/** Declares a server-visible Component: the server can read these fields from its blobs. */
export function serverComponent(name: string, doc: string, fields: FieldMap): ServerComponentDef {
  return { kind: "serverComponent", name, doc, fields };
}

/** `itemDefs` → `item-defs`. */
function kebabCase(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}
