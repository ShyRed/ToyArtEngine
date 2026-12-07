/**
 * The document step of `assets:import` (M04 §11.2 step 6, AST-07, AST-16, D13).
 *
 * For every JSON content file whose suffix names a registered Asset document format (`.level.json`,
 * `.prefab.json`, `.animgraph.json`, a Game's own `data` formats), with a headless Game built from
 * the Project (engine + project Plugins and Level Scripts):
 *
 * 1. the `id` must be a valid Asset ID of the format's type (TAE7005); other JSON files are skipped
 *    with TAE7106;
 * 2. `loadDocument` (normalize, envelope, format migrations with the leaf diff, validation);
 * 3. `deps` and `links` from the schema walk (`document_references.ts`); `formerIds` become the
 *    entry's `aliases`; a reference written with a former ID warns TAE7013;
 * 4. the file's text: canonical (`formatDocument`) as it is, or with `--migrate` the document at the
 *    current format and Component versions with former IDs rewritten to current ones. A document at
 *    an older `formatVersion` warns (run `--migrate`). A changed text is a rewrite (TAE7105 under
 *    `--check`); the manifest hash is that of the written text;
 * 5. the cross-document check over every loaded document (`document_cross_check.ts`, TAE7108);
 * 6. the String Table check (M05 §10.4, `string_table_check.ts`): TAE9504 for mismatched message
 *    arguments, TAE9502 warnings for missing keys and incomplete plurals.
 *
 * @module
 */

import {
  type AssetId,
  type AssetManifestEntry,
  assetsErrors,
  assetTypeOf,
  type DocumentFormat,
  formatDocument,
  isAssetId,
  loadDocument,
} from "@toyart/assets";
import {
  isToyArtError,
  type RegistryView,
  type ToyArtError,
  type ValidationProblem,
} from "@toyart/core";
import { createGame, type HeadlessGame, type ProjectDefinition } from "@toyart/engine";
import { installGenerators } from "@toyart/procgen/generators";
import { migrateEntityEntries } from "../../packages/world/src/entities/migrate_entity_entries.ts";
import { entryMode } from "../../packages/world/src/entities/validate_entries.ts";
import { dialogueFormat } from "../../packages/engine/src/kit/dialogue/dialogue_format.ts";
import { worldTransformationFormat } from "../../packages/engine/src/kit/transformations/transformation_format.ts";
import type { StringTableDocument } from "@toyart/ui";
import { sha256 } from "./content_files.ts";
import { checkStringTables } from "./string_table_check.ts";
import { type CheckedDocument, crossCheckDocuments } from "./document_cross_check.ts";
import {
  type AliasMap,
  aliasMap,
  documentReferences,
  rewriteAliases,
} from "./document_references.ts";

/** One JSON document file of the content folder. */
export interface DocumentSource {
  /** Path relative to the content root ("levels/assets-demo.level.json"). */
  readonly file: string;
  readonly text: string;
}

/** Inputs of the document step. */
export interface DocumentImportOptions {
  readonly project: ProjectDefinition;
  /** Every `*.json` content file except sidecars, sorted by path. */
  readonly documents: readonly DocumentSource[];
  /** The binary Assets of the new manifest (for the cross-document check). */
  readonly binaryEntries: Readonly<Record<AssetId, AssetManifestEntry>>;
  /** `--migrate`: rewrite documents to the current versions and alias references to current IDs. */
  readonly migrate: boolean;
  /** `--check`: report, never rewrite. */
  readonly check: boolean;
}

/** What the document step produced. */
export interface DocumentImportResult {
  /** Manifest entries of the documents, by Asset ID. */
  readonly entries: Readonly<Record<AssetId, AssetManifestEntry>>;
  /** Documents whose canonical (or migrated) text differs from the file: written, or TAE7105 under --check. */
  readonly rewrites: readonly DocumentSource[];
  readonly warnings: readonly ToyArtError[];
  /** TAE7201, TAE7005, TAE7103, TAE7108, ...: any error fails the import. */
  readonly errors: readonly ToyArtError[];
}

/** A document that loaded, before its final text is chosen. */
interface LoadedDocument {
  readonly source: DocumentSource;
  readonly format: DocumentFormat<unknown>;
  readonly id: string;
  /** The parsed file, unchanged. */
  readonly raw: Record<string, unknown>;
  /** The loaded document: current format version, validated. */
  readonly loaded: Readonly<Record<string, unknown>>;
  readonly fromVersion: number;
}

/** State of one run. */
interface StepState {
  readonly game: HeadlessGame;
  readonly options: DocumentImportOptions;
  readonly warnings: ToyArtError[];
  readonly errors: ToyArtError[];
  /** Documents that failed to load, by their ID (when it was readable). */
  readonly failed: Map<string, ToyArtError>;
}

/** Runs the document step for one project. */
export async function importDocuments(
  options: DocumentImportOptions,
): Promise<DocumentImportResult> {
  const game = createGame({ headless: true, project: options.project });
  try {
    installGenerators(game.world); // registers the recipe document format (M11 §2)
    registerKitFormats(game); // dialogue and worldTransformation (M16 §13.1, §15.1)
    return await runStep({ game, options, warnings: [], errors: [], failed: new Map() });
  } finally {
    game.stop();
  }
}

/**
 * Registers the Gameplay Kit's document formats unless the Project's kit Plugins already did, so
 * every Project's dialogues and World Transformations are validated on import.
 */
export function registerKitFormats(game: HeadlessGame): void {
  const formats = game.assets.formats;
  for (const format of [dialogueFormat, worldTransformationFormat] as DocumentFormat<unknown>[]) {
    if (!formats.has(format.type)) formats.register(format);
  }
}

/** The registered Asset document format whose `fileSuffix` ends `file` (longest suffix wins). */
function formatOfFile(game: HeadlessGame, file: string): DocumentFormat<unknown> | undefined {
  const name = file.toLowerCase();
  return game.assets.formats.list()
    .filter((format) => format.assetType !== undefined && name.endsWith(format.fileSuffix))
    .sort((a, b) => b.fileSuffix.length - a.fileSuffix.length)[0];
}

/** Parses, checks the ID and loads one document; null after reporting a problem. */
function loadOne(state: StepState, source: DocumentSource): LoadedDocument | null {
  const { file, text } = source;
  const format = formatOfFile(state.game, file);
  if (format === undefined) {
    state.warnings.push(
      assetsErrors.fileSkipped({ file, reason: "not a registered document type" }),
    );
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    state.errors.push(assetsErrors.invalidDocument({ file, count: 1 }, [{
      path: "",
      message: `not valid JSON (${error instanceof Error ? error.message : error})`,
    }]));
    return null;
  }
  const record = typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const rawId = record.id;
  if (rawId !== undefined && !isIdOfType(rawId, format)) {
    state.errors.push(idMismatch(file, format, rawId));
    return null;
  }
  try {
    const loaded = loadDocument(format, raw, {
      registry: state.game.registry,
      file,
      checkLeaves: true,
    }) as unknown as Readonly<Record<string, unknown>>;
    // Older format versions may lack the id (Level v1): the migration adds it.
    if (!isIdOfType(loaded.id, format)) {
      state.errors.push(idMismatch(file, format, loaded.id));
      return null;
    }
    const version = record.formatVersion;
    const fromVersion = typeof version === "number" ? version : format.formatVersion;
    return { source, format, id: loaded.id, raw: record, loaded, fromVersion };
  } catch (error) {
    if (!isToyArtError(error)) throw error;
    state.errors.push(error);
    if (typeof rawId === "string") state.failed.set(rawId, error);
    return null;
  }
}

/** True when `id` is an Asset ID of the format's asset type. */
function isIdOfType(id: unknown, format: DocumentFormat<unknown>): id is string {
  return typeof id === "string" && isAssetId(id) && assetTypeOf(id) === format.assetType;
}

/** TAE7005: a document whose `id` is missing or not an Asset ID of its format's type. */
function idMismatch(file: string, format: DocumentFormat<unknown>, id: unknown): ToyArtError {
  return assetsErrors.assetTypeMismatch({
    site: `Document "${file}"`,
    expected: format.assetType!,
    id: String(id),
    actual: typeof id === "string" ? assetTypeOf(id) ?? "invalid ID" : "missing id",
  });
}

/**
 * `--migrate` of entity documents: every entry layer's Components at their current versions and a
 * matching `componentVersions` (Prefab Variant patches and instance entries migrate in patch mode,
 * as resolution does). Null after reporting a problem.
 */
function migrateComponents(
  state: StepState,
  document: LoadedDocument,
  body: Readonly<Record<string, unknown>>,
): Record<string, unknown> | null {
  if (!Array.isArray(body.entities) || typeof body.componentVersions !== "object") {
    return { ...body };
  }
  const registry: RegistryView = state.game.registry;
  const variant = typeof body.base === "string";
  const problems: ValidationProblem[] = [];
  const migrated = migrateEntityEntries(
    body.entities as readonly Readonly<Record<string, unknown>>[],
    body.componentVersions as Readonly<Record<string, unknown>>,
    registry,
    problems,
    { modeOf: (entry) => entryMode(entry, variant), checkLeaves: true },
  );
  if (problems.length > 0) {
    state.errors.push(assetsErrors.invalidDocument(
      { file: document.source.file, assetId: document.id, count: problems.length },
      problems,
    ));
    return null;
  }
  return { ...body, componentVersions: migrated.componentVersions, entities: migrated.entries };
}

/** The document as it will be written: as loaded, or migrated with aliases rewritten. */
function finalBody(
  state: StepState,
  document: LoadedDocument,
  aliases: AliasMap,
): Readonly<Record<string, unknown>> | null {
  if (!state.options.migrate) return document.loaded;
  const migrated = migrateComponents(state, document, document.loaded);
  return migrated === null ? null : rewriteAliases(migrated, aliases);
}

/** TAE7013 for every reference written with a former ID. */
function warnAliases(state: StepState, file: string, ids: readonly string[], aliases: AliasMap) {
  for (const alias of ids) {
    const current = aliases.get(alias);
    if (current !== undefined) {
      state.warnings.push(assetsErrors.assetIdAlias({ alias, id: current, file }));
    }
  }
}

async function runStep(state: StepState): Promise<DocumentImportResult> {
  const { options } = state;
  const loadedDocuments: LoadedDocument[] = [];
  for (const source of options.documents) {
    const loaded = loadOne(state, source);
    if (loaded !== null) loadedDocuments.push(loaded);
  }
  const aliasSources: Record<string, { aliases?: readonly string[] }> = {
    ...options.binaryEntries,
  };
  for (const document of loadedDocuments) {
    const formerIds = document.loaded.formerIds;
    aliasSources[document.id] = { aliases: Array.isArray(formerIds) ? formerIds as string[] : [] };
  }
  const aliases = aliasMap(aliasSources);

  const entries: Record<AssetId, AssetManifestEntry> = {};
  const rewrites: DocumentSource[] = [];
  const checked: CheckedDocument[] = [];
  for (const document of loadedDocuments) {
    const { file } = document.source;
    const body = finalBody(state, document, aliases);
    if (body === null) continue;
    if (!options.migrate && document.fromVersion < document.format.formatVersion) {
      state.warnings.push(assetsErrors.importOutOfDate({
        count: 1,
        files: [
          `${file} (${document.format.type} v${document.fromVersion}, current v${document.format.formatVersion}: run \`deno task assets:import --migrate\`)`,
        ],
      }));
    }
    const text = formatDocument((options.migrate ? body : document.raw) as never);
    if (text !== document.source.text) rewrites.push({ file, text });
    const references = documentReferences(document.format, body, state.game.registry);
    warnAliases(state, file, [...references.deps, ...references.links], aliases);
    const bytes = new TextEncoder().encode(text);
    const formerIds = Array.isArray(body.formerIds) ? body.formerIds as string[] : [];
    entries[document.id] = {
      type: document.format.assetType!,
      file,
      hash: await sha256(bytes),
      size: bytes.length,
      deps: [...references.deps],
      ...(references.links.length === 0 ? {} : { links: [...references.links] }),
      ...(formerIds.length === 0 ? {} : { aliases: [...formerIds] }),
    };
    checked.push({
      file,
      id: document.id,
      assetType: document.format.assetType!,
      body,
      references,
    });
  }

  for (const id of Object.keys(entries)) {
    const duplicates = loadedDocuments.filter((document) => document.id === id);
    if (duplicates.length > 1) {
      state.errors.push(assetsErrors.duplicateAssetIdInImport({
        id,
        files: duplicates.map((document) => document.source.file),
      }));
    }
  }

  const crossCheck = crossCheckDocuments({
    project: options.project.name,
    registry: state.game.registry,
    levelScripts: state.game.world.resource("levelScripts"),
    documents: checked,
    assetIds: new Set([...Object.keys(options.binaryEntries), ...Object.keys(entries)]),
    aliases,
    failed: state.failed,
  });
  if (crossCheck !== null) state.errors.push(crossCheck);
  const tables = loadedDocuments.filter((document) => document.format.type === "stringTable")
    .map((document) => document.loaded as unknown as StringTableDocument);
  const strings = checkStringTables(tables, options.project.ui?.defaultLocale ?? "en");
  state.warnings.push(...strings.warnings);
  state.errors.push(...strings.errors);
  return { entries, rewrites, warnings: state.warnings, errors: state.errors };
}
