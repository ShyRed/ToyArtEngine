/**
 * Canonical JSON (M04 §3.3, D4): the context-free text form of every committed document.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { IN_MEMORY_DOCUMENT_LIMITS } from "./document_limits.ts";
import type { DocumentEnvelope } from "./envelope.ts";
import { normalizeDocumentValue } from "./normalize.ts";
import { documentValueError } from "./value_errors.ts";

/** Head keys, in order; "$overrides" always sorts last. */
const HEAD_KEYS: readonly string[] = ["$schema", "type", "formatVersion", "id", "$prefab", "$add"];

/**
 * Key order of canonical JSON. Head keys first, in this order: "$schema", "type", "formatVersion",
 * "id" (envelope; inside entity entries "id" then "$prefab", "$add"); "$overrides" always last;
 * every other key sorted by UTF-16 code units (`a < b` on strings, the order Array.prototype.sort
 * uses without a comparator; never localeCompare).
 */
export function compareDocumentKeys(a: string, b: string): number {
  if (a === b) return 0;
  if (a === "$overrides") return 1;
  if (b === "$overrides") return -1;
  const headA = HEAD_KEYS.indexOf(a);
  const headB = HEAD_KEYS.indexOf(b);
  if (headA >= 0 || headB >= 0) {
    if (headA < 0) return 1;
    if (headB < 0) return -1;
    return headA - headB;
  }
  return a < b ? -1 : 1;
}

/**
 * A copy of a normalized value with object keys in canonical order. Normalized values are at most
 * IN_MEMORY_DOCUMENT_LIMITS.maxDepth deep, so recursion stays far from the stack limit.
 */
export function orderDocumentKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(orderDocumentKeys);
  if (typeof value !== "object" || value === null) return value;
  const record = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort(compareDocumentKeys)) {
    // Normalized values never hold the banned keys, so plain assignment is safe here.
    result[key] = orderDocumentKeys(record[key]);
  }
  return result;
}

/**
 * The normalized copy of an in-memory document (no size limits), or a thrown TAE7208/TAE7210 for
 * the first problem with every problem attached.
 */
export function normalizeForWriting(document: unknown): unknown {
  const problems: ValidationProblem[] = [];
  const normalized = normalizeDocumentValue(document, problems, "", {
    limits: IN_MEMORY_DOCUMENT_LIMITS,
  });
  if (problems.length > 0) throw documentValueError(problems);
  return normalized;
}

/**
 * Canonical JSON text, context-free (no registry, no format): the normalized value with keys
 * ordered by compareDocumentKeys at every level, then exactly `JSON.stringify(ordered, null, 2) + "\n"`
 * (2-space indent, "\n" line ends, every non-empty object and array expanded, numbers as
 * JSON.stringify writes them). Throws TAE7208 for values normalization rejects (a dump's
 * non-finite strings are ordinary strings by then).
 */
export function formatDocument(document: DocumentEnvelope): string {
  return JSON.stringify(orderDocumentKeys(normalizeForWriting(document)), null, 2) + "\n";
}
