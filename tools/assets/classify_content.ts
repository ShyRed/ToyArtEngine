/**
 * Step 1 of the import (M04 §11.2): the scanned content files by kind, with the problems of their
 * names and formats, and the warnings a mesh import reports (§11.4). Internal to the importer.
 *
 * @module
 */

import { assetsErrors, checkSupportedFile, MANIFEST_FILE_PATTERN } from "@toyart/assets";
import type { ToyArtError } from "@toyart/core";
import { classifyContentFile } from "./content_files.ts";
import type { RuleFinding } from "./mesh_rules.ts";

/** One TAE7110 warning listing a mesh's warning-level rule findings ([] when none; infos are not reported). */
export function meshFindingWarnings(
  file: string,
  findings: readonly RuleFinding[],
): ToyArtError[] {
  const problems = findings.filter((finding) => finding.level === "warning")
    .map((finding) => ({ path: finding.path, message: finding.message }));
  if (problems.length === 0) return [];
  return [assetsErrors.meshRuleWarnings({ file, count: problems.length }, problems)];
}

/** "Source/Toy Crate.glb" -> "source/toy-crate.glb": the lower-case kebab spelling of a path. */
export function kebabFilePath(file: string): string {
  return file.split("/").map((segment) =>
    segment.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+(?=\.|$)/g, "")
  ).join("/");
}

/** Asset types imported from binary sources with a sidecar. */
export type BinaryType = "mesh" | "texture" | "audio";

/** True for the kinds of binary sources. */
function isBinaryKind(kind: string): kind is BinaryType {
  return kind === "mesh" || kind === "texture" || kind === "audio";
}

/** The scanned content files by kind. */
export interface ClassifiedContent {
  readonly binaries: readonly { readonly file: string; readonly type: BinaryType }[];
  readonly sidecars: readonly string[];
  readonly documents: readonly string[];
}

/**
 * Classifies the scanned files into `errors` (TAE7010 for unsupported 3D formats, TAE7109 for Asset
 * files whose path the manifest cannot list) and `warnings` (TAE7106 for skipped files).
 */
export function classifyContent(
  files: readonly string[],
  errors: ToyArtError[],
  warnings: ToyArtError[],
): ClassifiedContent {
  const binaries: { file: string; type: BinaryType }[] = [];
  const sidecars: string[] = [];
  const documents: string[] = [];
  for (const file of files) {
    try {
      checkSupportedFile(file);
    } catch (error) {
      errors.push(error as ToyArtError);
      continue;
    }
    const kind = classifyContentFile(file);
    const listed = isBinaryKind(kind) || kind === "document";
    if (listed && !MANIFEST_FILE_PATTERN.test(file)) {
      errors.push(
        assetsErrors.contentFileNameNotAllowed({ file, suggestion: kebabFilePath(file) }),
      );
      continue;
    }
    // The sidecar of such a source: its source is the one reported.
    if (kind === "sidecar" && !MANIFEST_FILE_PATTERN.test(file)) continue;
    if (isBinaryKind(kind)) binaries.push({ file, type: kind });
    else if (kind === "sidecar") sidecars.push(file);
    else if (kind === "document") documents.push(file);
    else {
      const reason = kind === "midi"
        ? "MIDI loading arrives in M15"
        : "not an Asset type the importer handles";
      warnings.push(assetsErrors.fileSkipped({ file, reason }));
    }
  }
  return { binaries, sidecars, documents };
}
