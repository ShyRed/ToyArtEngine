/**
 * Loading a document (M04 §3.4, D2, D16): limits -> normalize -> envelope -> migrate -> validate ->
 * freeze. Nothing half-valid reaches the World.
 *
 * @module
 */

import { validateData, type ValidationProblem } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import { ASSET_ID_PREFIX, assetTypeOf, isAssetId } from "../asset_id.ts";
import { decodeDocumentBinary } from "./binary_document.ts";
import type { DocumentFormat, DocumentValidationContext } from "./document_format.ts";
import { DEFAULT_DOCUMENT_LIMITS, type DocumentLimits } from "./document_limits.ts";
import type { DocumentEnvelope } from "./envelope.ts";
import { migrateDocument } from "./migrate_document.ts";
import { normalizeDocumentValue } from "./normalize.ts";

/** Envelope keys: never part of a format's `fields`. */
const ENVELOPE_KEYS: ReadonlySet<string> = new Set([
  "$schema",
  "type",
  "formatVersion",
  "id",
  "formerIds",
]);

/** Deep-freezes plain objects and arrays in place (normalized values are at most 64 deep). */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/**
 * Limits -> normalize -> envelope -> migrate -> fields + format.validate -> deep-freeze. Throws one
 * TAE7201 listing every problem (TAE7208/7210 problems included).
 *
 * `raw` may be the parsed value, the JSON text (its UTF-8 size is checked against
 * `limits.maxBytes` before `JSON.parse`) or MessagePack bytes (`decodeDocumentBinary`). The format's
 * `fields` keys are validated with core `validateData`; every other top-level body key belongs to
 * the format's `validate` (M04 §3.2), and when a format has no `validate` such keys are unknown
 * (TAE7201). Migration errors keep their codes (TAE7202, TAE7204, TAE7205).
 */
export function loadDocument<T>(
  format: DocumentFormat<T>,
  raw: unknown,
  ctx: DocumentValidationContext & {
    readonly checkLeaves?: boolean;
    readonly limits?: DocumentLimits;
  },
): Readonly<T> & DocumentEnvelope {
  const limits = ctx.limits ?? DEFAULT_DOCUMENT_LIMITS;
  const at = ctx.file === undefined ? {} : { file: ctx.file };
  const fail = (problems: readonly ValidationProblem[], assetId?: unknown) =>
    assetsErrors.invalidDocument({
      ...at,
      type: format.type,
      formatVersion: format.formatVersion,
      ...(typeof assetId === "string" ? { assetId } : {}),
      count: problems.length,
    }, problems);

  const parsed = parseRaw(raw, limits, ctx.file, fail);
  const problems: ValidationProblem[] = [];
  const normalized = normalizeDocumentValue(parsed, problems, "", { limits });
  if (problems.length > 0) throw fail(problems);

  const { body } = migrateDocument(format, normalized, {
    checkLeaves: ctx.checkLeaves,
    file: ctx.file,
  });
  const record = body as Record<string, unknown>;
  checkEnvelope(format, record, problems);
  const fieldsPart: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    if (ENVELOPE_KEYS.has(key)) continue;
    if (Object.hasOwn(format.fields, key)) {
      fieldsPart[key] = record[key];
    } else if (format.validate === undefined) {
      problems.push({
        path: key,
        message: `unknown key "${key}"`,
        expected: "a key of the format",
        received: `"${key}"`,
      });
    }
  }
  for (const problem of validateData(format.fields, fieldsPart)) problems.push(problem);
  format.validate?.(body as Readonly<T>, ctx, problems);
  if (problems.length > 0) throw fail(problems, record.id);
  return deepFreeze(body) as Readonly<T> & DocumentEnvelope;
}

/** JSON text and MessagePack bytes -> a value, checking the byte limit first. */
function parseRaw(
  raw: unknown,
  limits: DocumentLimits,
  file: string | undefined,
  fail: (problems: readonly ValidationProblem[]) => Error,
): unknown {
  if (raw instanceof Uint8Array) return decodeDocumentBinary(raw, limits);
  if (typeof raw !== "string") return raw;
  if (raw.length * 3 > limits.maxBytes) {
    const bytes = raw.length > limits.maxBytes
      ? raw.length
      : new TextEncoder().encode(raw).byteLength;
    if (bytes > limits.maxBytes) {
      throw assetsErrors.documentLimitExceeded({
        ...(file === undefined ? {} : { file }),
        limit: "maxBytes",
        value: bytes,
        path: "",
      });
    }
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw fail([{ path: "", message: `not valid JSON: ${(error as Error).message}` }]);
  }
}

/** `id` and `formerIds` against the format's asset type; `$schema` is a string when present. */
function checkEnvelope(
  format: DocumentFormat<unknown>,
  body: Record<string, unknown>,
  problems: ValidationProblem[],
): void {
  if (body.$schema !== undefined && typeof body.$schema !== "string") {
    problems.push({ path: "$schema", message: "expected a string", expected: "a string" });
  }
  const assetType = format.assetType;
  if (assetType === undefined) {
    for (const key of ["id", "formerIds"]) {
      if (body[key] !== undefined) {
        problems.push({
          path: key,
          message: `"${format.type}" documents are not Assets and have no "${key}"`,
        });
      }
    }
    return;
  }
  const prefix = ASSET_ID_PREFIX[assetType];
  const checkId = (value: unknown, path: string): void => {
    if (typeof value !== "string" || !isAssetId(value) || assetTypeOf(value) !== assetType) {
      problems.push({
        path,
        message: `expected an Asset ID "${prefix}.<kebab-name>"`,
        expected: `"${prefix}.<kebab-name>"`,
        received: typeof value === "string" ? `"${value}"` : String(value),
      });
    }
  };
  checkId(body.id, "id");
  if (body.formerIds !== undefined) {
    if (!Array.isArray(body.formerIds)) {
      problems.push({ path: "formerIds", message: "expected an array of Asset IDs" });
    } else {
      body.formerIds.forEach((id, i) => checkId(id, `formerIds[${i}]`));
    }
  }
}
