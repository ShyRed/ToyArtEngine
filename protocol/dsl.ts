/**
 * The protocol DSL (M09 contract §3.1): the types and builders `protocol/schema.ts` uses to
 * declare every enum, struct and message of the wire protocol. `protocol/codegen.ts` reads the
 * declarations and writes the TS and C# codecs, the lock and the fixtures.
 *
 * Wire mapping: messages and structs are MessagePack arrays in field order; enums are integers
 * (the member index); an absent `optional` is `nil`; scalars are their MessagePack types.
 *
 * @module
 */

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

/** One message: `[id, [fields…]]` on the wire. */
export interface MessageDef {
  /** 1..9999 (engine range; Game protocols use 10000+ in NET-24). */
  readonly id: number;
  /** PascalCase. */
  readonly name: string;
  readonly doc: string;
  readonly direction: Direction;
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

/** Declares a message. Ids are stable; field order is the wire order; append new fields only. */
export function message(
  id: number,
  name: string,
  doc: string,
  direction: Direction,
  fields: FieldMap,
): MessageDef {
  return { id, name, doc, direction, fields };
}
