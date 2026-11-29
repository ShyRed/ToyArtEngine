/**
 * The Level expander of {@link resolveLevel} (M04 §6.5 step 3): builds a Level's flat entry list,
 * plain entries as they are and Prefab instances expanded in place (root, then children in Prefab
 * order, `$overrides` applied), then rewrites references to absolute Stable IDs and validates every
 * Component value. A missing or failed Prefab becomes one placeholder Entity whose overrides and
 * child references are set aside. Internal module.
 *
 * @module
 */

import { assetsErrors } from "@toyart/assets";
import {
  coreErrors,
  didYouMean,
  getLogger,
  type ToyArtError,
  type ValidationProblem,
} from "@toyart/core";
import { forEachDocumentReference, isRecord } from "../entities/document_data.ts";
import { checkComponentValue } from "../entities/validate_entries.ts";
import {
  applyComponentPatch,
  componentsOf,
  type EntryData,
  mapEntryReferences,
} from "../prefabs/prefab_patches.ts";
import {
  joinPath,
  mapRenamedPaths,
  type ResolvedPrefabInternal,
} from "../prefabs/resolve_prefab.ts";
import type { ResolvedLevelEntry } from "../seams.ts";
import { worldErrors } from "../world_errors.ts";
import type { ResolveLevelContext } from "./resolve_level.ts";

const levelLog = getLogger("level");

/** One resolution attempt of a Prefab (cached per Level). */
export type PrefabResult = ResolvedPrefabInternal | ToyArtError;

/** "/player" and "player" both name the Level's Stable ID "player". */
function levelReference(ref: string): string {
  return ref.startsWith("/") ? ref.slice(1) : ref;
}

/** Builds the flat entry list of one Level. */
export class LevelExpander {
  readonly failedPrefabs: string[] = [];
  readonly setAside: string[] = [];
  readonly #entries: {
    uid: string;
    prefabInstance: ResolvedLevelEntry["prefabInstance"];
    data: EntryData;
    source: string;
  }[] = [];
  /** Instance ids whose Prefab is missing: references to their children are set aside. */
  readonly #unresolved = new Set<string>();

  constructor(
    readonly ctx: ResolveLevelContext,
    readonly limit: number,
    readonly levelName: string,
  ) {}

  addPlain(entry: Readonly<Record<string, unknown>>, index: number): void {
    this.#count(1);
    this.#entries.push({
      uid: String(entry.id),
      prefabInstance: null,
      data: mapEntryReferences(this.ctx.registry, componentsOf(entry), levelReference),
      source: `entities[${index}]`,
    });
  }

  addInstance(entry: Readonly<Record<string, unknown>>, index: number, result: PrefabResult): void {
    const id = String(entry.id);
    const prefab = String(entry.$prefab);
    const own = mapEntryReferences(this.ctx.registry, componentsOf(entry), levelReference);
    if (result instanceof Error) {
      this.#placeholder(entry, id, prefab, own, index, result);
      return;
    }
    this.#count(result.entries.length);
    const overrides = new Map<string, EntryData>();
    const raw = entry.$overrides;
    const childPaths = result.entries.map((child) => child.path).filter((path) => path !== "");
    if (isRecord(raw)) {
      for (const key of Object.keys(raw)) {
        const path = mapRenamedPaths(result, key);
        if (!childPaths.includes(path)) {
          throw worldErrors.overrideTargetUnknown({
            path: key,
            prefab,
            candidates: didYouMean(key, childPaths),
          });
        }
        const patch = raw[key];
        if (isRecord(patch)) {
          overrides.set(
            path,
            mapEntryReferences(this.ctx.registry, componentsOf(patch), levelReference),
          );
        }
      }
    }
    for (const child of result.entries) {
      let data = mapEntryReferences(
        this.ctx.registry,
        child.data as EntryData,
        (ref) => ref.startsWith("/") ? ref.slice(1) : ref === "root" ? id : `${id}/${ref}`,
      );
      if (child.path === "") data = applyComponentPatch(this.ctx.registry, data, own);
      const patch = overrides.get(child.path);
      if (patch !== undefined) data = applyComponentPatch(this.ctx.registry, data, patch);
      this.#entries.push({
        uid: joinPath(id, child.path),
        prefabInstance: { prefab, path: child.path },
        data,
        source: `entities[${index}]<${child.prefab}#${child.path === "" ? "root" : child.path}>`,
      });
    }
  }

  /** §6.5: one Entity with the entry's own Components; overrides and child references set aside. */
  #placeholder(
    entry: Readonly<Record<string, unknown>>,
    id: string,
    prefab: string,
    own: EntryData,
    index: number,
    error: ToyArtError,
  ): void {
    levelLog.error(error);
    this.failedPrefabs.push(prefab);
    this.#unresolved.add(id);
    this.#count(1);
    const data: Record<string, Readonly<Record<string, unknown>>> = {};
    for (const name of Object.keys(own)) {
      const value = own[name];
      const component = this.ctx.registry.component(name);
      if (component === undefined || value === null) continue;
      const found: ValidationProblem[] = [];
      checkComponentValue(component, value, true, "authored", `entities[${index}].${name}`, found);
      if (found.length > 0) this.setAside.push(`entities[${index}].${name}`);
      else data[name] = value;
    }
    const drawn = ["model", "mesh", "paperCutout"].some((name) => Object.hasOwn(data, name));
    if (!drawn && this.ctx.registry.component("model") !== undefined) data.model = { asset: "" };
    if (isRecord(entry.$overrides)) {
      for (const path of Object.keys(entry.$overrides)) {
        this.setAside.push(`entities[${index}].$overrides.${path}`);
      }
    }
    this.#entries.push({
      uid: id,
      prefabInstance: { prefab, path: "", unresolved: true },
      data,
      source: `entities[${index}]<${prefab}>`,
    });
  }

  /** References checked (TAE7206) or set aside, data validated (TAE1001, TAE1003), uids unique (TAE1009). */
  finish(): ResolvedLevelEntry[] {
    const uids = new Set<string>();
    for (const entry of this.#entries) {
      if (uids.has(entry.uid)) throw coreErrors.duplicateStableId({ uid: entry.uid, entities: [] });
      uids.add(entry.uid);
    }
    const refProblems: ValidationProblem[] = [];
    const dataProblems: ValidationProblem[] = [];
    const out = this.#entries.map((entry): ResolvedLevelEntry => {
      const data: Record<string, Readonly<Record<string, unknown>>> = {};
      for (const name of Object.keys(entry.data)) {
        const component = this.ctx.registry.component(name);
        if (component === undefined) {
          throw coreErrors.unknownComponent({
            name,
            site: `Level "${this.levelName}" ${entry.source}`,
            candidates: this.ctx.registry.similarNames("component", name),
          });
        }
        let value = entry.data[name];
        const at = `${entry.source}.${name}`;
        const unresolvedRefs: string[] = [];
        forEachDocumentReference(component.fields, value, (ref, path) => {
          if (uids.has(ref)) return;
          if (this.#unresolved.has(ref.split("/")[0])) {
            unresolvedRefs.push(ref);
            this.setAside.push(`${at}.${path}`);
          } else {
            refProblems.push({
              path: `${at}.${path}`,
              message: `reference "${ref}" points nowhere in Level "${this.levelName}"`,
              received: `"${ref}"`,
            });
          }
        });
        if (unresolvedRefs.length > 0) {
          value = mapEntryReferences(this.ctx.registry, { [name]: value }, (ref) =>
            unresolvedRefs.includes(ref) ? null : ref)[name];
        }
        checkComponentValue(component, value, false, "authored", at, dataProblems);
        data[name] = value;
      }
      checkPortal(data, entry.source, dataProblems);
      return { uid: entry.uid, prefabInstance: entry.prefabInstance, data, source: entry.source };
    });
    if (dataProblems.length > 0) {
      throw coreErrors.invalidComponentData(
        { site: "loadLevel()", level: this.levelName },
        dataProblems,
      );
    }
    if (refProblems.length > 0) {
      throw assetsErrors.unresolvedReference({ count: refProblems.length }, refProblems);
    }
    return out;
  }

  /** TAE7409 before adding `more` entries past the limit. */
  #count(more: number): void {
    if (this.#entries.length + more > this.limit) {
      throw worldErrors.prefabExpansionTooLarge({
        prefab: `level "${this.levelName}"`,
        limit: this.limit,
        chain: [this.levelName],
      });
    }
  }
}

/** A resolved levelPortal names exactly one target. */
function checkPortal(
  data: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
  source: string,
  problems: ValidationProblem[],
): void {
  const portal = Object.hasOwn(data, "levelPortal") ? data.levelPortal : undefined;
  if (portal === undefined) return;
  const level = typeof portal.level === "string" ? portal.level : "";
  const codeLevel = typeof portal.codeLevel === "string" ? portal.codeLevel : "";
  if ((level === "") === (codeLevel === "")) {
    problems.push({
      path: `${source}.levelPortal`,
      message: "a levelPortal sets exactly one of `level` (Asset ID) and `codeLevel`",
    });
  }
}
