/**
 * Data Document formats (M04 §3.2, AST-07): what a format declares (type, version, body fields,
 * migrations, extra validation) and the define-time check of its migrations.
 *
 * `fields` describes the body keys whose shape core `Fields` can express. Keys whose shape depends
 * on the registry or is a union (entity entries, Style specs, manifest `import`/`meta`, graph states
 * and conditions) are checked by the format's `validate`, which also reports their unknown keys
 * (see the implementation note in M04 §3.2).
 *
 * @module
 */

import type { Fields, MigrationPaths, RegistryView, ValidationProblem } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import type { AssetType } from "../asset_id.ts";

/** One ordered upgrade step of a document format: body at version `from` -> body at `from + 1`. */
export interface DocumentMigration extends MigrationPaths {
  readonly from: number;
  /** One sentence for logs and the catalog: what changed. */
  readonly doc: string;
  /** Pure: returns a new value; must not mutate its input. Receives and returns the body without $schema. */
  migrate(body: Record<string, unknown>): Record<string, unknown>;
}

/** What a format's `validate` and `dependencies` receive. */
export interface DocumentValidationContext {
  /** The Game's registry (Component schemas) when available; null in pure tools. */
  readonly registry: RegistryView | null;
  readonly file?: string;
}

/** What a format's `jsonSchema` receives. */
export interface DocumentSchemaContext {
  readonly registry: RegistryView | null;
  /** Relative path from the schema being written to schemas/components/ ("components/"). */
  readonly componentSchemaBase: string;
}

/** A Data Document format. */
export interface DocumentFormat<T = unknown> {
  readonly type: string;
  /** Current version. Migrations must cover 1..formatVersion-1 contiguously (TAE7203 at define time). */
  readonly formatVersion: number;
  readonly doc: string;
  /** Asset type when documents of this format are Assets ("level", "prefab", "animationGraph", "data"). */
  readonly assetType?: AssetType;
  /** File suffix the importer and content plugin recognize: ".level.json". */
  readonly fileSuffix: string;
  /** Schema of the body's fixed fields (core Fields; envelope fields excluded). */
  readonly fields: Fields;
  readonly migrations: readonly DocumentMigration[];
  /**
   * Extra validation beyond `fields` (entity lists, cross-references). Pushes problems; never throws.
   * `ctx.registry` is the Game's registry (Component schemas) when available (null in pure tools).
   */
  validate?(body: Readonly<T>, ctx: DocumentValidationContext, problems: ValidationProblem[]): void;
  /** Asset IDs this document depends on, beyond `assetId`-format string fields found by the schema walk. */
  dependencies?(body: Readonly<T>, ctx: DocumentValidationContext): readonly string[];
  /** JSON Schema of the whole document; default: envelope + fieldsJsonSchema(fields). */
  jsonSchema?(ctx: DocumentSchemaContext): Record<string, unknown>;
}

/** The document `type` rule: camelCase; a Game's own formats use one dotted prefix ("myGame.dialogue"). */
export const DOCUMENT_TYPE_PATTERN: RegExp = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)?$/;

/** Define a format. Throws TAE7203 when migrations are not contiguous from 1. */
export function defineDocumentFormat<T>(definition: DocumentFormat<T>): DocumentFormat<T> {
  const { type, formatVersion, migrations } = definition;
  if (typeof type !== "string" || !DOCUMENT_TYPE_PATTERN.test(type)) {
    throw assetsErrors.invalidDocumentFormat({
      type: String(type),
      reason: 'type must be camelCase, optionally with one dotted prefix ("myGame.dialogue")',
    });
  }
  if (!Number.isSafeInteger(formatVersion) || formatVersion < 1) {
    throw assetsErrors.invalidDocumentFormat({
      type,
      reason: "formatVersion must be an integer >= 1",
    });
  }
  const froms = migrations.map((migration) => migration.from);
  let contiguous = froms.length === formatVersion - 1;
  for (let from = 1; from < formatVersion && contiguous; from++) {
    contiguous = froms.filter((value) => value === from).length === 1;
  }
  if (!contiguous) {
    throw assetsErrors.invalidDocumentFormat({
      type,
      reason: `migrations must cover 1..${formatVersion - 1} contiguously (found: ${
        froms.length === 0 ? "none" : froms.join(", ")
      })`,
    });
  }
  return definition;
}
