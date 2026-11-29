/**
 * The cross-document check of `assets:import` (M04 §11.2 step 6, D13): after every document of a
 * Project is loaded, every `deps`/`links` entry must name an Asset of the new manifest (or one of
 * its aliases), every Prefab must resolve (`resolvePrefab`: cycles, nesting, `$add`, renamed paths,
 * expansion limit) and every Level must resolve (`resolveLevel`: unknown `$overrides` paths
 * TAE7407, unresolved references TAE7206, unknown Level Scripts TAE7303, Component values). Every
 * problem is collected, with its file and path, into one TAE7108 error, so a broken reference fails
 * CI instead of the running Game. Headless; nothing is rendered or spawned.
 *
 * @module
 */

import { assetsErrors } from "@toyart/assets";
import {
  captureLogs,
  didYouMean,
  isToyArtError,
  type RegistryView,
  type ToyArtError,
  type ValidationProblem,
} from "@toyart/core";
import { resolveLevel } from "../../packages/world/src/level/resolve_level.ts";
import type { LevelDocument } from "../../packages/world/src/level/level_document.ts";
import type { LevelScripts } from "../../packages/world/src/level/level_scripts.ts";
import type { PrefabDocument } from "../../packages/world/src/prefabs/prefab_document.ts";
import {
  type PrefabSource,
  resolvePrefab,
} from "../../packages/world/src/prefabs/resolve_prefab.ts";
import { worldErrors } from "../../packages/world/src/world_errors.ts";
import { type AliasMap, type DocumentReferences, pathsOfString } from "./document_references.ts";

/** One loaded document of the Project. */
export interface CheckedDocument {
  /** Content-relative file. */
  readonly file: string;
  readonly id: string;
  /** The format's asset type ("level", "prefab", "animationGraph", "data"). */
  readonly assetType: string;
  /** The loaded (format-migrated) document, as written. */
  readonly body: Readonly<Record<string, unknown>>;
  readonly references: DocumentReferences;
}

/** Inputs of {@link crossCheckDocuments}. */
export interface CrossCheckInput {
  readonly project: string;
  readonly registry: RegistryView;
  readonly levelScripts: LevelScripts;
  /** Every document that loaded. */
  readonly documents: readonly CheckedDocument[];
  /** Asset IDs of the new manifest (binary Assets and loaded documents). */
  readonly assetIds: ReadonlySet<string>;
  readonly aliases: AliasMap;
  /** Documents that failed to load, by ID, with their error (already reported; not repeated). */
  readonly failed: ReadonlyMap<string, ToyArtError>;
}

/** The problem path of `path` inside `file` ("levels/a.level.json: entities[2].$prefab"). */
function at(file: string, path: string): string {
  return path === "" ? file : `${file}: ${path}`;
}

/** Problems of an error thrown while resolving `document`, with paths into its file. */
function errorProblems(document: CheckedDocument, error: unknown): ValidationProblem[] {
  if (!isToyArtError(error)) {
    return [{
      path: document.file,
      message: String(error instanceof Error ? error.message : error),
    }];
  }
  if (error.problems.length > 0) {
    return error.problems.map((problem) => ({
      path: at(document.file, problem.path),
      message: /^TAE\d{4}/.test(problem.message)
        ? problem.message
        : `${error.code}: ${problem.message}`,
    }));
  }
  return [{ path: at(document.file, locate(document, error)), message: summary(error) }];
}

/** "TAE7407 Unknown override target: ..." (the first line of the message). */
function summary(error: ToyArtError): string {
  return `${error.code} ${error.title}: ${error.what}`;
}

/** The document path an error is about, when its details name one (TAE7407's override path). */
function locate(document: CheckedDocument, error: ToyArtError): string {
  const path = error.details.path;
  const prefab = error.details.prefab;
  const entities = document.body.entities;
  if (typeof path !== "string" || !Array.isArray(entities)) return "";
  const index = entities.findIndex((entry) =>
    typeof entry === "object" && entry !== null &&
    (prefab === undefined || entry.$prefab === prefab) &&
    typeof entry.$overrides === "object" && entry.$overrides !== null &&
    Object.hasOwn(entry.$overrides, path)
  );
  return index < 0 ? "" : `entities[${index}].$overrides.${path}`;
}

/** The Prefab documents of the Project, read by resolution (aliases resolve to the current ID). */
function prefabSource(input: CrossCheckInput): PrefabSource {
  const prefabs = new Map<string, Readonly<PrefabDocument>>();
  for (const document of input.documents) {
    if (document.assetType === "prefab") {
      prefabs.set(document.id, document.body as unknown as PrefabDocument);
    }
  }
  const known = [...prefabs.keys()].sort();
  return {
    document(id) {
      const current = input.aliases.get(id) ?? id;
      const prefab = prefabs.get(current);
      if (prefab !== undefined) return prefab;
      const failed = input.failed.get(current);
      if (failed !== undefined) return failed;
      return worldErrors.unknownPrefab({ prefab: id, candidates: didYouMean(id, known) });
    },
  };
}

/** Every `deps`/`links` entry that names no Asset (and no alias) of the new manifest. */
function missingReferences(input: CrossCheckInput, document: CheckedDocument): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  const known = (id: string) =>
    input.assetIds.has(id) || input.aliases.has(id) || input.failed.has(id);
  const report = (id: string, kind: string) => {
    const candidates = didYouMean(id, [...input.assetIds]);
    const hint = candidates.length === 0 ? "" : ` (did you mean "${candidates[0]}"?)`;
    const paths = pathsOfString(document.body, id);
    for (const path of paths.length === 0 ? [""] : paths) {
      problems.push({
        path: at(document.file, path),
        message: `TAE7001: missing ${kind} "${id}": no Asset of the project has this ID${hint}`,
      });
    }
  };
  for (const id of document.references.deps) if (!known(id)) report(id, "dependency");
  for (const id of document.references.links) if (!known(id)) report(id, "link");
  return problems;
}

/**
 * Runs the check; returns null when every document resolves, otherwise one TAE7108 error whose
 * problems list every failure (file, path, code). Resolution logs (a Level's placeholder for a
 * missing Prefab) are captured, since the missing Prefab is reported as a problem instead.
 */
export function crossCheckDocuments(input: CrossCheckInput): ToyArtError | null {
  const problems: ValidationProblem[] = [];
  const source = prefabSource(input);
  const capture = captureLogs();
  try {
    for (const document of input.documents) {
      const missing = missingReferences(input, document);
      problems.push(...missing);
      if (document.assetType === "prefab") {
        try {
          resolvePrefab(document.id, { registry: input.registry, source, checkLeaves: true });
        } catch (error) {
          problems.push(...errorProblems(document, error));
        }
      } else if (document.assetType === "level") {
        try {
          const resolution = resolveLevel(document.body as unknown as LevelDocument, {
            registry: input.registry,
            prefabs: source,
            levelScripts: input.levelScripts,
            checkLeaves: true,
          });
          const reported = new Set(missing.map((problem) => problem.message));
          for (const prefab of new Set(resolution.failedPrefabs)) {
            if ([...reported].some((message) => message.includes(`"${prefab}"`))) continue;
            problems.push({
              path: at(document.file, pathsOfString(document.body, prefab)[0] ?? ""),
              message:
                `TAE7308: Prefab "${prefab}" does not resolve; the Level would spawn a placeholder`,
            });
          }
        } catch (error) {
          problems.push(...errorProblems(document, error));
        }
      }
    }
  } finally {
    capture.dispose();
  }
  if (problems.length === 0) return null;
  return assetsErrors.contentCrossCheckFailed(
    { project: input.project, count: problems.length },
    problems,
  );
}
