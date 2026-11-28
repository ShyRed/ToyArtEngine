/**
 * Canonical MessagePack documents (M04 §3.3 R1, R2): the same data model as canonical JSON in a
 * fully specified binary encoding. The SHA-256 of these bytes is the document's content hash.
 *
 * @module
 */

import { decode, encode } from "@msgpack/msgpack";
import type { ToyArtError, ValidationProblem } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import { normalizeForWriting } from "./canonical_json.ts";
import {
  DEFAULT_DOCUMENT_LIMITS,
  type DocumentLimits,
  IN_MEMORY_DOCUMENT_LIMITS,
} from "./document_limits.ts";
import type { DocumentEnvelope } from "./envelope.ts";
import { normalizeDocumentValue } from "./normalize.ts";
import { documentValueError } from "./value_errors.ts";

/**
 * Canonical MessagePack bytes of the normalized document (rules R2): smallest integer encodings for
 * safe integers, float64 for every other number, smallest string/array/map headers, map keys sorted
 * by UTF-16 code units, no bin/ext/timestamp, undefined keys absent. Throws TAE7208/TAE7210 for
 * values normalization rejects.
 */
export function encodeDocumentBinary(document: DocumentEnvelope): Uint8Array {
  return encode(normalizeForWriting(document), {
    sortKeys: true,
    ignoreUndefined: true,
    forceFloat32: false,
    // The encoder's own default (100) is below what normalization accepts for in-memory documents,
    // so normalization stays the one depth check (TAE7210), as for formatDocument.
    maxDepth: IN_MEMORY_DOCUMENT_LIMITS.maxDepth + 1,
  });
}

/** UTF-8 needs at most 3 bytes per UTF-16 code unit; normalization checks the UTF-16 length. */
const MAX_UTF8_BYTES_PER_UNIT = 3;

/** Only string map keys: numbers and other key types are not document keys. */
function stringKeysOnly(key: unknown): string {
  if (typeof key === "string") return key;
  throw new TypeError(`a map key is a ${typeof key}, not a string`);
}

/**
 * Decodes canonical or non-canonical MessagePack (TAE7209 on malformed input, a non-object root,
 * bin/ext/timestamp values, integers outside ±(2^53 − 1) or non-string map keys). Passes
 * maxStrLength, maxArrayLength, maxMapLength from the limits and maxBinLength = maxExtLength = 0,
 * then runs normalizeDocumentValue.
 *
 * Byte length above `limits.maxBytes` and arrays, maps or strings above their limits are TAE7210.
 */
export function decodeDocumentBinary(
  bytes: Uint8Array,
  limits: DocumentLimits = DEFAULT_DOCUMENT_LIMITS,
): DocumentEnvelope {
  if (bytes.byteLength > limits.maxBytes) {
    throw assetsErrors.documentLimitExceeded({
      limit: "maxBytes",
      value: bytes.byteLength,
      path: "",
    });
  }
  let value: unknown;
  try {
    value = decode(bytes, {
      useBigInt64: true,
      mapKeyConverter: stringKeysOnly,
      maxStrLength: finiteOr(limits.maxStringLength * MAX_UTF8_BYTES_PER_UNIT),
      maxArrayLength: finiteOr(limits.maxKeysPerObject),
      maxMapLength: finiteOr(limits.maxKeysPerObject),
      maxBinLength: 0,
      maxExtLength: 0,
    });
  } catch (error) {
    throw decodeError(error);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw assetsErrors.binaryDecodeFailed({ reason: "the root is not a document object" });
  }
  const converted = convertDecoded(value);
  const problems: ValidationProblem[] = [];
  const normalized = normalizeDocumentValue(converted, problems, "", { limits });
  if (problems.length > 0) throw documentValueError(problems);
  return normalized as DocumentEnvelope;
}

/** The library's own limits: 4294967295 means "no limit" for it. */
function finiteOr(limit: number): number {
  return Number.isFinite(limit) ? limit : 4_294_967_295;
}

/** Library errors: limit errors are TAE7210 (bin and ext stay TAE7209: they are never allowed). */
function decodeError(error: unknown): ToyArtError {
  const reason = String((error as Error)?.message ?? error);
  const limit = /Max length exceeded: (map length|array length|UTF-8 byte length) \((\d+)\)/.exec(
    reason,
  );
  if (limit !== null) {
    const isString = limit[1] === "UTF-8 byte length";
    return assetsErrors.documentLimitExceeded({
      limit: isString ? "maxStringLength" : "maxKeysPerObject",
      value: Number(limit[2]),
      path: "",
    }, [{ path: "", message: `TAE7210: ${reason}` }]);
  }
  return assetsErrors.binaryDecodeFailed({ reason });
}

/**
 * Replaces 64-bit integers (decoded as bigint) by numbers and rejects what JSON cannot hold: bigints
 * outside ±(2^53 − 1), bin (Uint8Array), ext and timestamp (Date) values. Iterative, in place (the
 * decoder's fresh objects).
 */
function convertDecoded(root: object): object {
  const pending: { readonly value: unknown; readonly path: string }[] = [{ value: root, path: "" }];
  while (pending.length > 0) {
    const { value, path } = pending.pop()!;
    if (typeof value !== "object" || value === null) continue;
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) {
      throw assetsErrors.binaryDecodeFailed({
        reason: `${path === "" ? "the root" : path} holds a bin, ext or timestamp value`,
      });
    }
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const child = record[key];
      const childPath = Array.isArray(value)
        ? `${path}[${key}]`
        : path === ""
        ? key
        : `${path}.${key}`;
      if (typeof child === "bigint") {
        if (child > BigInt(Number.MAX_SAFE_INTEGER) || child < BigInt(-Number.MAX_SAFE_INTEGER)) {
          throw assetsErrors.binaryDecodeFailed({
            reason: `${childPath} holds the integer ${child}, outside ±(2^53 − 1)`,
          });
        }
        record[key] = Number(child);
      } else if (typeof child === "object" && child !== null) {
        pending.push({ value: child, path: childPath });
      }
    }
  }
  return root;
}
