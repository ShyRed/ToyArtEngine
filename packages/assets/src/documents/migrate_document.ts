/**
 * Document migrations (M04 §3.4, WLD-05, D3): upgrade a raw document to the current format version,
 * checking after every step that no leaf was dropped silently.
 *
 * @module
 */

import { checkNoDroppedLeaves, type ValidationProblem } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import type { DocumentFormat } from "./document_format.ts";
import { readEnvelope } from "./envelope.ts";

/** The result of {@link migrateDocument}. */
export interface MigrationResult<T> {
  /** Migrated body, envelope fields included, formatVersion = current. */
  readonly body: T;
  readonly fromVersion: number;
  /** The `doc` line of every step applied, in order (empty when already current). */
  readonly steps: readonly string[];
}

/**
 * Upgrade a raw document to the current format version. Checks the envelope, applies document
 * migrations in order and, when checkLeaves (default true in tests, tools and dev builds), runs
 * checkNoDroppedLeaves after every step with that step's moves/removes. Does not validate the body
 * (loadDocument does).
 *
 * Errors: TAE7201 (envelope), TAE7205 (another type), TAE7202 (newer than the format), TAE7204
 * (a step dropped leaves, every path listed), TAE7201 (a step returned no object). `$schema` is
 * kept as it was and never passed to a step.
 */
export function migrateDocument<T>(
  format: DocumentFormat<T>,
  raw: unknown,
  options: { readonly checkLeaves?: boolean; readonly file?: string } = {},
): MigrationResult<T> {
  const envelope = readEnvelope(raw, options.file);
  const at = options.file === undefined ? {} : { file: options.file };
  if (envelope.type !== format.type) {
    throw assetsErrors.documentTypeMismatch({
      ...at,
      expected: format.type,
      actual: envelope.type,
    });
  }
  if (envelope.formatVersion > format.formatVersion) {
    throw assetsErrors.documentTooNew({
      ...at,
      type: format.type,
      formatVersion: envelope.formatVersion,
      supported: format.formatVersion,
    });
  }
  const checkLeaves = options.checkLeaves ?? true;
  const { $schema, ...rest } = raw as Record<string, unknown>;
  let body: Record<string, unknown> = rest;
  const steps: string[] = [];
  for (let version = envelope.formatVersion; version < format.formatVersion; version++) {
    const step = format.migrations.find((migration) => migration.from === version);
    if (step === undefined) continue; // defineDocumentFormat guarantees every step (TAE7203)
    const label = `${format.type} ${version} -> ${version + 1}`;
    const before = checkLeaves ? structuredClone(body) : body;
    const output = step.migrate(body);
    if (typeof output !== "object" || output === null || Array.isArray(output)) {
      throw assetsErrors.invalidDocument({
        ...at,
        type: format.type,
        formatVersion: version,
        count: 1,
      }, [
        { path: "", message: `migration ${label} returned no object` },
      ]);
    }
    const next: Record<string, unknown> = { ...output, formatVersion: version + 1 };
    if (checkLeaves) {
      const problems: ValidationProblem[] = [];
      checkNoDroppedLeaves(before, next, step, label, problems);
      if (problems.length > 0) {
        throw assetsErrors.migrationDroppedValues({ label, count: problems.length }, problems);
      }
    }
    body = next;
    steps.push(step.doc);
  }
  const migrated = $schema === undefined ? body : { $schema, ...body };
  return { body: migrated as T, fromVersion: envelope.formatVersion, steps };
}
