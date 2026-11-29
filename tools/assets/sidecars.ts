/**
 * Asset sidecars (M04 §10.2a, §11.2 step 2): the committed `<file>.asset.json` that holds a binary
 * source's Asset ID and import settings. Planning is pure: given the binary sources (with their
 * SHA-256), the sidecar texts and the previous manifest, it decides each source's ID, which
 * sidecars to create (first import), which orphan sidecars follow a renamed source (re-paired by
 * unchanged hash) and which are errors (TAE7107 orphan, TAE7103 duplicate ID, TAE7005 wrong prefix).
 *
 * @module
 */

import {
  assetIdFromFile,
  type AssetManifestDocument,
  assetsErrors,
  type AssetSidecarDocument,
  assetSidecarFormat,
  assetTypeOf,
  formatDocument,
  isAssetId,
  loadDocument,
  sidecarFileOf,
} from "@toyart/assets";
import type { ToyArtError, ValidationProblem } from "@toyart/core";

/** A binary source file of the content folder. */
export interface BinarySource {
  /** Path relative to the content root ("source/char-windup-toy.glb"). */
  readonly file: string;
  /** "sha256-<hex>" of its bytes. */
  readonly hash: string;
  /** "mesh" or "texture" (from the extension). */
  readonly type: "mesh" | "texture";
}

/** A sidecar file found in the content folder. */
export interface SidecarFile {
  readonly file: string;
  readonly text: string;
}

/** The ID and settings a binary source imports with. */
export interface SidecarAssignment {
  readonly source: BinarySource;
  readonly sidecarFile: string;
  readonly sidecar: AssetSidecarDocument;
}

/** What {@link planSidecars} decided. */
export interface SidecarPlan {
  /** One per binary source with a usable sidecar, in source order. */
  readonly assignments: readonly SidecarAssignment[];
  /** Sidecars to create (first import), canonical text. */
  readonly creates: readonly SidecarFile[];
  /** Orphan sidecars to move next to their renamed source (canonical text, `$schema` for the new folder). */
  readonly renames: readonly {
    readonly from: string;
    readonly to: string;
    readonly text: string;
  }[];
  /** Sidecars kept in place whose text is not canonical (§11.1): their canonical text. */
  readonly rewrites: readonly SidecarFile[];
  readonly errors: readonly ToyArtError[];
}

/** Inputs of {@link planSidecars}. */
export interface SidecarPlanInput {
  readonly sources: readonly BinarySource[];
  readonly sidecars: readonly SidecarFile[];
  /** The manifest of the previous import (for re-pairing renamed sources by hash), or null. */
  readonly previousManifest: AssetManifestDocument | null;
  /** "$schema" value for created sidecars, relative to the sidecar's folder; omitted when null. */
  readonly schemaPath: (sidecarFile: string) => string | null;
}

/** Keys of `import` per asset type. */
const IMPORT_KEYS: Readonly<Record<"mesh" | "texture", readonly string[]>> = {
  mesh: ["compression", "textures"],
  texture: ["usage", "mipmaps"],
};

/** Parses and validates one sidecar (TAE7201 for invalid documents). */
export function parseSidecar(file: string, text: string): AssetSidecarDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw assetsErrors.invalidDocument({ file, type: "assetSidecar", count: 1 }, [
      { path: "", message: `not valid JSON (${error instanceof Error ? error.message : error})` },
    ]);
  }
  const document = loadDocument(assetSidecarFormat, raw, { registry: null, file });
  const problems: ValidationProblem[] = [];
  if (document.type !== "assetSidecar") {
    problems.push({ path: "type", message: 'must be "assetSidecar"' });
  }
  if (typeof document.asset !== "string" || !isAssetId(document.asset)) {
    problems.push({ path: "asset", message: "must be an Asset ID (<prefix>.<kebab-name>)" });
  }
  for (const [i, alias] of (document.aliases ?? []).entries()) {
    if (!isAssetId(alias)) problems.push({ path: `aliases[${i}]`, message: "must be an Asset ID" });
  }
  if (problems.length > 0) {
    throw assetsErrors.invalidDocument(
      { file, type: "assetSidecar", formatVersion: 1, count: problems.length },
      problems,
    );
  }
  return document;
}

/** Problems of a sidecar for a source of `type` (wrong ID prefix: TAE7005; foreign import keys: TAE7201). */
function sidecarFitProblems(
  sidecarFile: string,
  sidecar: AssetSidecarDocument,
  type: "mesh" | "texture",
): ToyArtError | null {
  const actual = assetTypeOf(sidecar.asset);
  if (actual !== type) {
    return assetsErrors.assetTypeMismatch({
      site: `Sidecar "${sidecarFile}"`,
      expected: type,
      id: sidecar.asset,
      actual: actual ?? "unknown type",
    });
  }
  const foreign = Object.keys(sidecar.import ?? {}).filter((key) =>
    !IMPORT_KEYS[type].includes(key)
  );
  if (foreign.length === 0) return null;
  return assetsErrors.invalidDocument(
    { file: sidecarFile, type: "assetSidecar", formatVersion: 1, count: foreign.length },
    foreign.map((key) => ({
      path: `import.${key}`,
      message: `not a ${type} import setting (${IMPORT_KEYS[type].join(", ")})`,
    })),
  );
}

/** The canonical text of a new sidecar for `asset`. */
export function newSidecarText(asset: string, schema: string | null): string {
  return formatDocument({
    ...(schema === null ? {} : { $schema: schema }),
    type: "assetSidecar",
    formatVersion: 1,
    asset,
  } as AssetSidecarDocument);
}

/**
 * The canonical text of a sidecar's JSON `text`; with `schema` (not undefined) its `$schema` is
 * replaced (null removes it). Null when the text is not a JSON object.
 */
function canonicalSidecarText(text: string, schema?: string | null): string | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const { $schema, ...rest } = raw as Record<string, unknown>;
  const kept = schema === undefined ? $schema : schema;
  return formatDocument({
    ...(kept === null || kept === undefined ? {} : { $schema: kept }),
    ...rest,
  } as unknown as AssetSidecarDocument);
}

/** Applies the §10.2a rules. Pure: reads nothing, writes nothing. */
export function planSidecars(input: SidecarPlanInput): SidecarPlan {
  const errors: ToyArtError[] = [];
  const parsed = new Map<string, AssetSidecarDocument>();
  for (const { file, text } of input.sidecars) {
    try {
      parsed.set(file, parseSidecar(file, text));
    } catch (error) {
      errors.push(error as ToyArtError);
    }
  }
  const sourceFiles = new Set(input.sources.map((source) => source.file));
  const assignments = new Map<string, SidecarAssignment>();
  const pending: BinarySource[] = [];
  for (const source of input.sources) {
    const sidecarFile = sidecarFileOf(source.file);
    const sidecar = parsed.get(sidecarFile);
    if (sidecar !== undefined) assignments.set(source.file, { source, sidecarFile, sidecar });
    else if (!input.sidecars.some((s) => s.file === sidecarFile)) pending.push(source);
  }
  const renames: { from: string; to: string; text: string }[] = [];
  for (const { file, text } of input.sidecars) {
    const sidecar = parsed.get(file);
    const sourceFile = file.slice(0, -".asset.json".length);
    if (sidecar === undefined || sourceFiles.has(sourceFile)) continue;
    const previous = input.previousManifest?.assets[sidecar.asset];
    const match = previous?.source === undefined
      ? undefined
      : pending.find((source) => source.hash === previous.source!.hash);
    if (match === undefined) {
      errors.push(assetsErrors.orphanSidecar({ sidecar: file, id: sidecar.asset }));
      continue;
    }
    pending.splice(pending.indexOf(match), 1);
    const to = sidecarFileOf(match.file);
    // A relative $schema only resolves from the sidecar's own folder.
    renames.push({
      from: file,
      to,
      text: canonicalSidecarText(text, input.schemaPath(to)) ?? text,
    });
    assignments.set(match.file, { source: match, sidecarFile: to, sidecar });
  }
  const creates: SidecarFile[] = [];
  for (const source of pending) {
    const asset = assetIdFromFile(source.file);
    if (asset === null) {
      errors.push(assetsErrors.invalidAssetId({ id: source.file, suggestion: "" }));
      continue;
    }
    const sidecarFile = sidecarFileOf(source.file);
    const text = newSidecarText(asset, input.schemaPath(sidecarFile));
    creates.push({ file: sidecarFile, text });
    assignments.set(source.file, {
      source,
      sidecarFile,
      sidecar: { type: "assetSidecar", formatVersion: 1, asset } as AssetSidecarDocument,
    });
  }
  const ordered = input.sources.map((source) => assignments.get(source.file))
    .filter((assignment): assignment is SidecarAssignment => assignment !== undefined);
  const usable: SidecarAssignment[] = [];
  for (const assignment of ordered) {
    const problem = sidecarFitProblems(
      assignment.sidecarFile,
      assignment.sidecar,
      assignment.source.type,
    );
    if (problem === null) usable.push(assignment);
    else errors.push(problem);
  }
  const byId = new Map<string, string[]>();
  for (const { sidecar, source } of usable) {
    byId.set(sidecar.asset, [...(byId.get(sidecar.asset) ?? []), source.file]);
  }
  for (const [id, files] of byId) {
    if (files.length > 1) errors.push(assetsErrors.duplicateAssetIdInImport({ id, files }));
  }
  const moved = new Set(renames.map((rename) => rename.from));
  const rewrites: SidecarFile[] = [];
  for (const { file, text } of input.sidecars) {
    if (!parsed.has(file) || moved.has(file)) continue;
    const canonical = canonicalSidecarText(text);
    if (canonical !== null && canonical !== text) rewrites.push({ file, text: canonical });
  }
  return { assignments: usable, creates, renames, rewrites, errors };
}
