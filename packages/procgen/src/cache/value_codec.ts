/**
 * Bytes of a plain data value for the Generation Cache (M21 contract §11.3, namespace `job`):
 * generation jobs (for their keys) and results. A little-endian header length, a JSON header (the
 * value with every typed array replaced by a reference to the body) and the arrays' bytes. Pure.
 *
 * Plain objects, arrays, strings, booleans, null, finite numbers, `undefined` and typed arrays
 * round-trip; anything else (a class instance, a Map or Set, a function, a non-finite number, a
 * cycle) makes {@link encodeCacheValue} answer null, so such a value is simply not cached.
 * Decoding gives every typed array a buffer of its own: callers may transfer one to a worker
 * without detaching the others.
 *
 * @module
 */

/** Codec version: bytes of another version decode to null (a miss). */
export const VALUE_CODEC_VERSION = 1;

/** The key that marks an encoded typed array or `undefined` in the header. */
const MARK = "\u0000";

const TYPED_ARRAYS = [
  Float32Array,
  Float64Array,
  Uint8Array,
  Uint16Array,
  Uint32Array,
  Int8Array,
  Int16Array,
  Int32Array,
  Uint8ClampedArray,
] as const;

type TypedArray = InstanceType<typeof TYPED_ARRAYS[number]>;
/** Constructor index, byte offset in the body, element count. */
type ArrayRef = readonly [number, number, number];

/** Thrown inside the encoder for a value it cannot represent. */
class Unencodable extends Error {}

/** The bytes of `value`, or null when it holds something the codec cannot represent. */
export function encodeCacheValue(value: unknown): Uint8Array<ArrayBuffer> | null {
  const arrays: TypedArray[] = [];
  let bodyBytes = 0;
  const ancestors = new Set<object>();
  const toJson = (node: unknown): unknown => {
    if (node === undefined) return { [MARK]: 0 };
    if (node === null || typeof node === "string" || typeof node === "boolean") return node;
    if (typeof node === "number") {
      if (!Number.isFinite(node)) throw new Unencodable();
      return node;
    }
    if (typeof node !== "object") throw new Unencodable();
    if (ArrayBuffer.isView(node)) {
      const kind = TYPED_ARRAYS.findIndex((type) => node.constructor === type);
      if (kind < 0) throw new Unencodable();
      const array = node as TypedArray;
      const ref: ArrayRef = [kind, bodyBytes, array.length];
      arrays.push(array);
      bodyBytes += array.byteLength;
      return { [MARK]: ref };
    }
    if (ancestors.has(node)) throw new Unencodable();
    ancestors.add(node);
    try {
      if (Array.isArray(node)) return node.map(toJson);
      const prototype = Object.getPrototypeOf(node);
      if (prototype !== Object.prototype && prototype !== null) throw new Unencodable();
      // fromEntries defines own properties, so a "__proto__" key stays a plain key.
      return Object.fromEntries(
        Object.entries(node).map(([key, child]) => {
          if (key === MARK) throw new Unencodable();
          return [key, toJson(child)];
        }),
      );
    } finally {
      ancestors.delete(node);
    }
  };
  let header: Uint8Array;
  try {
    header = new TextEncoder().encode(
      JSON.stringify({ version: VALUE_CODEC_VERSION, value: toJson(value) }),
    );
  } catch {
    return null;
  }
  const bodyStart = 4 + header.byteLength;
  const bytes = new Uint8Array(bodyStart + bodyBytes);
  new DataView(bytes.buffer).setUint32(0, header.byteLength, true);
  bytes.set(header, 4);
  let at = bodyStart;
  for (const array of arrays) {
    bytes.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), at);
    at += array.byteLength;
  }
  return bytes;
}

/**
 * The value of `bytes` as {@link encodeCacheValue} wrote it, or null when they are not bytes of
 * this codec version (a value that was null itself also decodes to null).
 */
export function decodeCacheValue(bytes: Uint8Array): unknown {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const length = view.getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))) as {
      readonly version: number;
      readonly value: unknown;
    };
    if (header.version !== VALUE_CODEC_VERSION) return null;
    const bodyStart = bytes.byteOffset + 4 + length;
    const fromJson = (node: unknown): unknown => {
      if (node === null || typeof node !== "object") return node;
      if (Array.isArray(node)) return node.map(fromJson);
      const record = node as Record<string, unknown>;
      if (MARK in record) {
        const ref = record[MARK];
        if (ref === 0) return undefined;
        const [kind, at, count] = ref as ArrayRef;
        const type = TYPED_ARRAYS[kind];
        const start = bodyStart + at;
        const end = start + count * type.BYTES_PER_ELEMENT;
        if (end > bytes.byteOffset + bytes.byteLength) throw new RangeError("truncated");
        return new type(bytes.buffer.slice(start, end) as ArrayBuffer);
      }
      return Object.fromEntries(Object.keys(record).map((key) => [key, fromJson(record[key])]));
    };
    return fromJson(header.value);
  } catch {
    return null;
  }
}
