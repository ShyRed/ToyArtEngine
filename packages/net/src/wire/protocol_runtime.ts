/**
 * Small helpers the generated protocol codec (`../generated/protocol.g.ts`) calls: field checks
 * for the validators, enum reading, and the JSON debug form's typed readers. Every failure is a
 * TAE8107 with an empty path; the generated code prepends the field path as the error unwinds.
 *
 * Not part of the public API of `@toyart/net`.
 *
 * @module
 */

import { decodeBase64 } from "./base64.ts";
import type { MessagePackReader } from "./msgpack_reader.ts";
import { invalidMessage } from "./wire_path.ts";

// ---- MessagePack reading ---------------------------------------------------------------------

/** Consumes a `nil` and returns true, or returns false and leaves the next value in place. */
export function takeNil(reader: MessagePackReader): boolean {
  if (reader.peekType() !== "nil") return false;
  reader.readNil();
  return true;
}

/** Reads an enum's wire index and returns the member name. */
export function readEnum<T extends string>(reader: MessagePackReader, values: readonly T[]): T {
  const offset = reader.offset;
  const index = reader.readInt();
  if (index < 0 || index >= values.length) {
    throw invalidMessage("", offset, `enum value ${index} is not in 0..${values.length - 1}`);
  }
  return values[index];
}

/** Reads an array header and refuses one longer than `maxItems` before reading any item. */
export function readArrayLength(reader: MessagePackReader, maxItems: number): number {
  const offset = reader.offset;
  const length = reader.readArrayHeader();
  if (length > maxItems) {
    throw invalidMessage("", offset, `${length} items exceed the limit of ${maxItems}`);
  }
  return length;
}

/** Throws for a missing non-optional struct field (MessagePack: at `offset`; JSON: null). */
export function requireStruct(offset: number | null): never {
  throw invalidMessage("", offset, "required struct is missing");
}

/** An own property of a parsed JSON object, or undefined (never an inherited one). */
export function jsonField(object: Readonly<Record<string, unknown>>, name: string): unknown {
  return Object.hasOwn(object, name) ? object[name] : undefined;
}

// ---- Validation --------------------------------------------------------------------------------

/** Checks a struct value is an object. */
export function checkObject(value: unknown): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalidMessage("", null, "expected an object");
  }
}

/** Checks a boolean. */
export function checkBool(value: unknown): void {
  if (typeof value !== "boolean") throw invalidMessage("", null, "expected a boolean");
}

/** Checks an integer within `[min, max]`. */
export function checkInt(value: unknown, min: number, max: number): void {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw invalidMessage("", null, `expected an integer, got ${describe(value)}`);
  }
  if (value < min || value > max) {
    throw invalidMessage("", null, `${value} is outside ${min}..${max}`);
  }
}

/** Checks a number. */
export function checkNumber(value: unknown): void {
  if (typeof value !== "number") {
    throw invalidMessage("", null, `expected a number, got ${describe(value)}`);
  }
}

/** Checks a string of at most `maxLength` UTF-16 code units. */
export function checkString(value: unknown, maxLength: number): void {
  if (typeof value !== "string") {
    throw invalidMessage("", null, `expected a string, got ${describe(value)}`);
  }
  if (value.length > maxLength) {
    throw invalidMessage("", null, `string of ${value.length} characters exceeds ${maxLength}`);
  }
}

/** Checks bytes of at most `maxBytes`. */
export function checkBytes(value: unknown, maxBytes: number): void {
  if (!(value instanceof Uint8Array)) throw invalidMessage("", null, "expected a Uint8Array");
  if (value.length > maxBytes) {
    throw invalidMessage("", null, `${value.length} bytes exceed the limit of ${maxBytes}`);
  }
}

/** Checks an array of at most `maxItems` items; returns its length. */
export function checkArray(value: unknown, maxItems: number): number {
  if (!Array.isArray(value)) throw invalidMessage("", null, "expected an array");
  if (value.length > maxItems) {
    throw invalidMessage("", null, `${value.length} items exceed the limit of ${maxItems}`);
  }
  return value.length;
}

/** Checks an enum member name. */
export function checkEnum(value: unknown, index: Readonly<Record<string, number>>): void {
  if (typeof value !== "string" || !Object.hasOwn(index, value)) {
    throw invalidMessage(
      "",
      null,
      `${describe(value)} is not one of ${Object.keys(index).join(", ")}`,
    );
  }
}

// ---- JSON debug form ---------------------------------------------------------------------------

/** A JSON object (struct or message fields). */
export function jsonObject(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalidMessage("", null, "expected a JSON object");
  }
  return value as Record<string, unknown>;
}

/** A JSON boolean. */
export function jsonBool(value: unknown): boolean {
  if (typeof value !== "boolean") throw invalidMessage("", null, "expected a boolean");
  return value;
}

/** A JSON number (limits are checked by the validator). */
export function jsonNumber(value: unknown): number {
  if (typeof value !== "number") throw invalidMessage("", null, "expected a number");
  return value;
}

/** A JSON string. */
export function jsonString(value: unknown): string {
  if (typeof value !== "string") throw invalidMessage("", null, "expected a string");
  return value;
}

/** Base64 text → bytes. */
export function jsonBytes(value: unknown): Uint8Array {
  const bytes = typeof value === "string" ? decodeBase64(value) : null;
  if (bytes === null) throw invalidMessage("", null, "expected base64 text");
  return bytes;
}

/** An enum member name. */
export function jsonEnum<T extends string>(value: unknown, values: readonly T[]): T {
  if (typeof value !== "string" || !(values as readonly string[]).includes(value)) {
    throw invalidMessage("", null, `${describe(value)} is not one of ${values.join(", ")}`);
  }
  return value as T;
}

/** A JSON array of at most `maxItems` items. */
export function jsonArray(value: unknown, maxItems: number): readonly unknown[] {
  if (!Array.isArray(value)) throw invalidMessage("", null, "expected an array");
  if (value.length > maxItems) {
    throw invalidMessage("", null, `${value.length} items exceed the limit of ${maxItems}`);
  }
  return value;
}

/** True when `value` nests objects and arrays no deeper than `maxDepth`. */
export function jsonDepthWithin(value: unknown, maxDepth: number): boolean {
  if (typeof value !== "object" || value === null) return true;
  if (maxDepth <= 0) return false;
  const children = Array.isArray(value) ? value : Object.values(value);
  for (const child of children) {
    if (!jsonDepthWithin(child, maxDepth - 1)) return false;
  }
  return true;
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value.slice(0, 40));
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return Array.isArray(value) ? "an array" : typeof value;
}
