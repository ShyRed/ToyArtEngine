/**
 * The canonical encoding behind `hashWorld` (M02 contract §3.5): Component schemas compiled once into
 * encoder nodes, and a streaming MurmurHash3_x86_32 that consumes uint32 words without a buffer.
 *
 * Every item of the §3.5 table is a sequence of uint32 words. The words are fed to the hash as the
 * little-endian 4-byte blocks of `murmur3()`, so hashing words `w0..wn` equals `murmur3(bytes, 0)`
 * over their little-endian bytes. Compiling a schema allocates; encoding with a compiled schema does
 * not (records reuse a key stack, numbers reuse one DataView).
 *
 * @module
 */

import { murmur3Finish, murmur3MixBlock } from "../random/murmur3.ts";
import type { FieldDef, Fields, RecordField, VariantField } from "./schema.ts";

/** A schema's fields in declaration order, each compiled to an encoder node. */
export interface CompiledFields {
  readonly names: readonly string[];
  readonly nodes: readonly EncoderNode[];
}

/** One compiled field kind. Several §3.5 rows share a node kind (for example every string kind). */
type EncoderNode =
  | { readonly kind: "float64" } // number, integer, tick
  | { readonly kind: "range" }
  | { readonly kind: "boolean" }
  | { readonly kind: "string" } // string, enum, color, hex
  | { readonly kind: "literal"; readonly value: string | number; readonly text: string }
  | { readonly kind: "vec2" }
  | { readonly kind: "vec3" }
  | { readonly kind: "quat" }
  | { readonly kind: "entity" }
  | { readonly kind: "object"; readonly fields: CompiledFields }
  | {
    readonly kind: "record";
    readonly value: EncoderNode;
    readonly sortedKeys?: readonly string[];
  }
  | { readonly kind: "list"; readonly item: EncoderNode }
  | { readonly kind: "optional"; readonly inner: EncoderNode }
  | {
    readonly kind: "variant";
    readonly tag: string;
    readonly caseIndex: ReadonlyMap<string, number>;
    readonly cases: readonly CompiledFields[];
  };

/** The word an absent optional encodes to. */
const ABSENT_OPTIONAL = 0xffffffff;

const compiledBySchema = new WeakMap<Fields, CompiledFields>();

/**
 * The compiled form of a schema, built on the first call and cached by the schema object. A field
 * kind without a §3.5 row throws here, so `hashWorld` fails on its first call for that schema.
 */
export function compileFields(fields: Fields, path: string): CompiledFields {
  const cached = compiledBySchema.get(fields);
  if (cached !== undefined) return cached;
  const names = Object.keys(fields);
  const nodes = names.map((name) => compileField(fields[name], `${path}.${name}`));
  const compiled: CompiledFields = { names, nodes };
  compiledBySchema.set(fields, compiled);
  return compiled;
}

function compileField(def: FieldDef, path: string): EncoderNode {
  switch (def.kind) {
    case "number":
    case "integer":
    case "tick":
      return { kind: "float64" };
    case "range":
      return { kind: "range" };
    case "boolean":
      return { kind: "boolean" };
    case "string":
    case "enum":
    case "color":
    case "hex":
      return { kind: "string" };
    case "literal":
      return { kind: "literal", value: def.value, text: String(def.value) };
    case "vec2":
      return { kind: "vec2" };
    case "vec3":
      return { kind: "vec3" };
    case "quat":
      return { kind: "quat" };
    case "entity":
      return { kind: "entity" };
    case "object":
      return { kind: "object", fields: compileFields(def.fields, path) };
    case "record":
      return compileRecord(def, path);
    case "list":
      return { kind: "list", item: compileField(def.item, `${path}[]`) };
    case "optional":
      return { kind: "optional", inner: compileField(def.field, path) };
    case "variant":
      return compileVariant(def, path);
    default:
      throw new Error(
        `hashWorld() cannot hash the field kind "${
          (def as { kind: unknown }).kind
        }" at ${path}: add a row for it to the canonical encoding (M02 contract §3.5) first.`,
      );
  }
}

function compileRecord(def: RecordField, path: string): EncoderNode {
  const value = compileField(def.value, `${path}{}`);
  // With `keys`, exactly those keys exist (validation), so their sorted order is fixed by the schema.
  if (def.keys === undefined) return { kind: "record", value };
  return { kind: "record", value, sortedKeys: [...def.keys].sort(compareCodeUnits) };
}

function compileVariant(def: VariantField, path: string): EncoderNode {
  const caseNames = Object.keys(def.cases);
  return {
    kind: "variant",
    tag: def.tag,
    caseIndex: new Map(caseNames.map((name, index) => [name, index])),
    cases: caseNames.map((name) => compileFields(def.cases[name], `${path}<${name}>`)),
  };
}

/** Ascending UTF-16 code-unit order (what `<` on strings compares). */
function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Streaming MurmurHash3_x86_32 over uint32 words (seed 0) plus the §3.5 encoders. One instance per
 * module: `hashWorld` is synchronous and never re-entered, so `begin()` resets it for each call.
 */
class WordHasher {
  #hash = 0;
  #words = 0;
  readonly #float = new DataView(new ArrayBuffer(8));
  /** Keys of the records being encoded; nested records use the slots above their parent's. */
  readonly #keyStack: string[] = [];
  #keyTop = 0;

  begin(): void {
    this.#hash = 0;
    this.#words = 0;
    this.#keyTop = 0;
  }

  /** The finished unsigned 32-bit hash of every word fed since `begin()`. */
  finish(): number {
    return murmur3Finish(this.#hash, this.#words * 4);
  }

  word(value: number): void {
    this.#hash = murmur3MixBlock(this.#hash, value >>> 0);
    this.#words++;
  }

  /** The two little-endian uint32 words of the float64 bits (0 and -0 differ). */
  float64(value: number): void {
    this.#float.setFloat64(0, value, true);
    this.#mixFloat();
  }

  /**
   * Mixes the float64 just stored in the scratch DataView. Callers store vector components
   * themselves (`setFloat64(0, v.x, true)`), so a double read from a field is never boxed into a
   * new heap number on its way into a call (the PERF-05 gate catches that allocation).
   */
  #mixFloat(): void {
    this.word(this.#float.getUint32(0, true));
    this.word(this.#float.getUint32(4, true));
  }

  /** Its length, then one word per UTF-16 code unit. */
  string(value: string): void {
    this.word(value.length);
    for (let i = 0; i < value.length; i++) this.word(value.charCodeAt(i));
  }

  /** A schema's fields in declaration order (no names: the schema fixes them). */
  fields(compiled: CompiledFields, data: Readonly<Record<string, unknown>>): void {
    const { names, nodes } = compiled;
    for (let i = 0; i < names.length; i++) this.value(nodes[i], data[names[i]]);
  }

  value(node: EncoderNode, value: unknown): void {
    switch (node.kind) {
      case "float64":
        return this.float64(value as number);
      case "range": {
        const pair = value as readonly [number, number];
        this.#float.setFloat64(0, pair[0], true);
        this.#mixFloat();
        this.#float.setFloat64(0, pair[1], true);
        return this.#mixFloat();
      }
      case "boolean":
        return this.word(value === true ? 1 : 0);
      case "string":
        return this.string(value as string);
      case "literal":
        // A number literal is encoded as its decimal string (precomputed: the value is constant).
        return this.string(
          value === node.value ? node.text : typeof value === "string" ? value : String(value),
        );
      case "vec2": {
        const v = value as { readonly x: number; readonly y: number };
        this.#float.setFloat64(0, v.x, true);
        this.#mixFloat();
        this.#float.setFloat64(0, v.y, true);
        return this.#mixFloat();
      }
      case "vec3": {
        const v = value as { readonly x: number; readonly y: number; readonly z: number };
        this.#float.setFloat64(0, v.x, true);
        this.#mixFloat();
        this.#float.setFloat64(0, v.y, true);
        this.#mixFloat();
        this.#float.setFloat64(0, v.z, true);
        return this.#mixFloat();
      }
      case "quat": {
        const q = value as {
          readonly x: number;
          readonly y: number;
          readonly z: number;
          readonly w: number;
        };
        this.#float.setFloat64(0, q.x, true);
        this.#mixFloat();
        this.#float.setFloat64(0, q.y, true);
        this.#mixFloat();
        this.#float.setFloat64(0, q.z, true);
        this.#mixFloat();
        this.#float.setFloat64(0, q.w, true);
        return this.#mixFloat();
      }
      case "entity":
        return this.word(value === null || value === undefined ? 0 : value as number);
      case "object":
        return this.fields(node.fields, value as Readonly<Record<string, unknown>>);
      case "record":
        return this.#record(node, value as Readonly<Record<string, unknown>>);
      case "list": {
        const items = value as readonly unknown[];
        this.word(items.length);
        for (let i = 0; i < items.length; i++) this.value(node.item, items[i]);
        return;
      }
      case "optional":
        if (value === undefined) return this.word(ABSENT_OPTIONAL);
        this.word(0);
        return this.value(node.inner, value);
      case "variant": {
        const data = value as Readonly<Record<string, unknown>>;
        const index = node.caseIndex.get(data[node.tag] as string) ?? ABSENT_OPTIONAL;
        this.word(index);
        if (index !== ABSENT_OPTIONAL) this.fields(node.cases[index], data);
        return;
      }
    }
  }

  /** Its entry count, then the entries in ascending key order, each as key (string) then value. */
  #record(
    node: Extract<EncoderNode, { kind: "record" }>,
    data: Readonly<Record<string, unknown>>,
  ): void {
    if (node.sortedKeys !== undefined) {
      const keys = node.sortedKeys;
      this.word(keys.length);
      for (let i = 0; i < keys.length; i++) {
        this.string(keys[i]);
        this.value(node.value, data[keys[i]]);
      }
      return;
    }
    const stack = this.#keyStack;
    const start = this.#keyTop;
    let end = start;
    for (const key in data) {
      if (end < stack.length) stack[end] = key;
      else stack.push(key);
      end++;
    }
    sortRange(stack, start, end);
    this.#keyTop = end;
    this.word(end - start);
    for (let i = start; i < end; i++) {
      this.string(stack[i]);
      this.value(node.value, data[stack[i]]);
    }
    for (let i = start; i < end; i++) stack[i] = ""; // Do not keep the keys alive.
    this.#keyTop = start;
  }
}

/** Insertion sort of `keys[start..end)` in code-unit order (records are small; no allocation). */
function sortRange(keys: string[], start: number, end: number): void {
  for (let i = start + 1; i < end; i++) {
    const key = keys[i];
    let j = i - 1;
    while (j >= start && keys[j] > key) {
      keys[j + 1] = keys[j];
      j--;
    }
    keys[j + 1] = key;
  }
}

/** The module's hasher (see {@link WordHasher}). */
export const wordHasher: WordHasher = new WordHasher();
