/**
 * Writes the QA-06 fixtures `schemas/fixtures/protocol/messages.json` (M09 contract §3.4): per
 * message one case with every optional present and every array of two items, and one
 * `<Message>.empty` case with optionals absent and arrays empty. Each case has the JSON debug form
 * and the MessagePack bytes as lowercase hex.
 *
 * Sample values come from one deterministic counter over the whole file. They rotate through every
 * integer width a field's limits allow, exact floats, ASCII and non-ASCII strings of every
 * MessagePack string form (fixstr, str8, str16), and bytes of 0, 1 and 300. The bytes are written by a schema interpreter on the in-repo `MessagePackWriter`,
 * independently of the generated codec, so the fixture test compares two implementations.
 *
 * @module
 */

import { MessagePackWriter } from "../../packages/net/src/wire/msgpack_writer.ts";
import { encodeBase64 } from "../../packages/net/src/wire/base64.ts";
import {
  enumOf,
  type ProtocolModel,
  type ResolvedField,
  type ResolvedType,
  structOf,
} from "./model.ts";

/** One fixture case. */
export interface FixtureCase {
  readonly name: string;
  readonly id: number;
  readonly json: { readonly type: string; readonly data: Record<string, unknown> };
  readonly msgpack: string;
}

/** The fixture file. */
export interface FixtureFile {
  readonly protocolVersion: number;
  readonly cases: readonly FixtureCase[];
}

/** Integer samples in rotation: fixint, uint8/16/32, uint64, negative fixint, int8/16/32, int64. */
const INT_SAMPLES = [
  5,
  200,
  40000,
  3000000000,
  5000000000,
  -7,
  -100,
  -30000,
  -2000000000,
  -5000000000,
];
const FLOAT_SAMPLES = [0.5, -2.25, 1024.125];
/**
 * String samples in rotation: short ASCII and non-ASCII (fixstr) and 40 UTF-8 bytes (str8 where the
 * field allows 28 code units), each cut to the field's limit. A field that allows the 300-byte
 * {@link LONG_STRING_SAMPLE} (210 code units) always gets it, so str16 is always covered.
 */
const STRING_SAMPLES = ["toy", "toy-ä✓", "level.tabletop", "toy-ä✓-".repeat(4)];
const LONG_STRING_SAMPLE = "toy-ä✓-".repeat(30);
const BYTES_LENGTHS = [1, 300, 0];

/** `text` cut to at most `maxLength` UTF-16 code units, never splitting a surrogate pair. */
export function cutString(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  const last = text.charCodeAt(maxLength - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? maxLength - 1 : maxLength;
  return text.slice(0, end);
}

/** Builds every fixture case of `model`. */
export function generateFixtures(model: ProtocolModel): FixtureFile {
  const samples = new SampleSource(model);
  const cases: FixtureCase[] = [];
  for (const message of model.messages) {
    for (const variant of ["full", "empty"] as const) {
      const data = samples.record(message.fields, variant);
      const writer = new MessagePackWriter();
      writer.writeArrayHeader(2);
      writer.writeInt(message.id);
      writeRecord(model, writer, message.fields, data);
      cases.push({
        name: variant === "full" ? message.name : `${message.name}.empty`,
        id: message.id,
        json: { type: message.name, data: toJson(model, message.fields, data) },
        msgpack: toHex(writer.view()),
      });
    }
  }
  return { protocolVersion: model.version, cases };
}

/** The file text: two-space JSON, one trailing newline. */
export function formatFixtures(file: FixtureFile): string {
  return JSON.stringify(file, null, 2) + "\n";
}

/** Lowercase hex with single spaces. */
export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");
}

class SampleSource {
  readonly #model: ProtocolModel;
  #ints = 0;
  #floats = 0;
  #strings = 0;
  #bytes = 0;
  #enums = 0;
  #bools = 0;

  constructor(model: ProtocolModel) {
    this.#model = model;
  }

  record(fields: readonly ResolvedField[], variant: "full" | "empty"): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const field of fields) out[field.name] = this.value(field.type, variant);
    return out;
  }

  value(type: ResolvedType, variant: "full" | "empty"): unknown {
    switch (type.kind) {
      case "bool":
        return this.#bools++ % 2 === 0;
      case "int":
        return this.#int(type.min, type.max);
      case "float32":
      case "float64":
        return FLOAT_SAMPLES[this.#floats++ % FLOAT_SAMPLES.length];
      case "string": {
        const text = type.maxLength >= LONG_STRING_SAMPLE.length
          ? LONG_STRING_SAMPLE
          : STRING_SAMPLES[this.#strings++ % STRING_SAMPLES.length];
        return cutString(text, type.maxLength);
      }
      case "bytes": {
        const length = Math.min(type.maxBytes, BYTES_LENGTHS[this.#bytes % BYTES_LENGTHS.length]);
        const seed = this.#bytes++;
        return Uint8Array.from({ length }, (_, i) => (i * 7 + seed * 13) & 0xff);
      }
      case "enum": {
        const values = enumOf(this.#model, type.name).values;
        return values[this.#enums++ % values.length];
      }
      case "struct":
        return this.record(structOf(this.#model, type.name).fields, variant);
      case "optional":
        return variant === "empty" ? null : this.value(type.value, variant);
      case "array": {
        if (variant === "empty") return [];
        const count = Math.min(2, type.maxItems);
        return Array.from({ length: count }, () => this.value(type.item, variant));
      }
    }
  }

  #int(min: number, max: number): number {
    for (let tries = 0; tries < INT_SAMPLES.length; tries++) {
      const candidate = INT_SAMPLES[this.#ints++ % INT_SAMPLES.length];
      if (candidate >= min && candidate <= max) return candidate;
    }
    return Math.max(min, Math.min(max, 0));
  }
}

/** Writes a struct or message field array by interpreting the model. */
function writeRecord(
  model: ProtocolModel,
  writer: MessagePackWriter,
  fields: readonly ResolvedField[],
  data: Record<string, unknown>,
): void {
  writer.writeArrayHeader(fields.length);
  for (const field of fields) writeValue(model, writer, field.type, data[field.name]);
}

function writeValue(
  model: ProtocolModel,
  writer: MessagePackWriter,
  type: ResolvedType,
  value: unknown,
): void {
  switch (type.kind) {
    case "bool":
      return writer.writeBool(value as boolean);
    case "int":
      return writer.writeInt(value as number);
    case "float32":
      return writer.writeFloat32(value as number);
    case "float64":
      return writer.writeFloat64(value as number);
    case "string":
      return writer.writeString(value as string);
    case "bytes":
      return writer.writeBytes(value as Uint8Array);
    case "enum":
      return writer.writeInt(enumOf(model, type.name).values.indexOf(value as string));
    case "struct":
      return writeRecord(
        model,
        writer,
        structOf(model, type.name).fields,
        value as Record<string, unknown>,
      );
    case "optional":
      if (value === null) return writer.writeNil();
      return writeValue(model, writer, type.value, value);
    case "array": {
      const items = value as unknown[];
      writer.writeArrayHeader(items.length);
      for (const item of items) writeValue(model, writer, type.item, item);
    }
  }
}

function toJson(
  model: ProtocolModel,
  fields: readonly ResolvedField[],
  data: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) out[field.name] = jsonValue(model, field.type, data[field.name]);
  return out;
}

function jsonValue(model: ProtocolModel, type: ResolvedType, value: unknown): unknown {
  switch (type.kind) {
    case "bytes":
      return encodeBase64(value as Uint8Array);
    case "struct":
      return toJson(model, structOf(model, type.name).fields, value as Record<string, unknown>);
    case "optional":
      return value === null ? null : jsonValue(model, type.value, value);
    case "array":
      return (value as unknown[]).map((item) => jsonValue(model, type.item, item));
    default:
      return value;
  }
}
