/**
 * The Data Document envelope (M04 §3.1): `type`, `formatVersion`, optional `$schema`, and `id` and
 * `formerIds` for documents that are Assets.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import { DOCUMENT_TYPE_PATTERN } from "./document_format.ts";

/** The fixed head of every Data Document. */
export interface DocumentEnvelope {
  /** Editor/agent hint; preserved by formatDocument, ignored by loading. */
  readonly $schema?: string;
  /** camelCase format name: "level", "prefab", "assetManifest", "animationGraph", "worldDump", "engineCatalog", or a Game's own. */
  readonly type: string;
  /** Version of the format the body follows; integer >= 1. */
  readonly formatVersion: number;
  /** Asset ID; required when the format is an Asset (DocumentFormat.assetType set), absent otherwise. */
  readonly id?: string;
  /**
   * Asset documents only: IDs this document had before a deliberate rename. The manifest lists them
   * as `aliases`, so old references keep resolving (TAE7013 warning) until `--migrate` rewrites them.
   */
  readonly formerIds?: readonly string[];
}

/** Reads and checks the envelope only (TAE7201 for a missing/invalid type or formatVersion). */
export function readEnvelope(value: unknown, file?: string): DocumentEnvelope {
  const problems: ValidationProblem[] = [];
  const at = file === undefined ? {} : { file };
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    problems.push({ path: "", message: "a document is a JSON object" });
    throw assetsErrors.invalidDocument({ ...at, count: 1 }, problems);
  }
  const record = value as Record<string, unknown>;
  const type = record.type;
  const formatVersion = record.formatVersion;
  if (typeof type !== "string" || !DOCUMENT_TYPE_PATTERN.test(type)) {
    problems.push({ path: "type", message: 'expected a camelCase format name such as "level"' });
  }
  if (
    typeof formatVersion !== "number" || !Number.isSafeInteger(formatVersion) || formatVersion < 1
  ) {
    problems.push({ path: "formatVersion", message: "expected an integer >= 1" });
  }
  if (problems.length > 0) {
    throw assetsErrors.invalidDocument({ ...at, count: problems.length }, problems);
  }
  return record as unknown as DocumentEnvelope;
}
