/**
 * Prefab resolution (WLD-03, M04 §7.2): variants, nesting and overrides flatten to one list of
 * {@link ResolvedEntry} in spawn order. The order is fixed: every document layer is migrated with
 * its own `componentVersions` first; then base -> variant chain -> enclosing Prefab's overrides ->
 * (later, in the Level or spawnPrefab) the instance itself.
 *
 * References inside a resolved Prefab are paths local to it ("root", "lid", "gear/arm"); a
 * reference starting with "/" is absolute and resolved when spawned.
 *
 * @module
 */

import { assetsErrors, DEFAULT_DOCUMENT_LIMITS, type DocumentLimits } from "@toyart/assets";
import {
  didYouMean,
  type RegistryView,
  type ToyArtError,
  type ValidationProblem,
} from "@toyart/core";
import { isRecord } from "../entities/document_data.ts";
import { isAddEntry, isInstanceEntry } from "../entities/entry_rules.ts";
import { migrateEntityEntries } from "../entities/migrate_entity_entries.ts";
import { entryMode } from "../entities/validate_entries.ts";
import { worldErrors } from "../world_errors.ts";
import type { PrefabDocument } from "./prefab_document.ts";
import type { ResolvedEntry, ResolvedPrefab } from "./prefab_library.ts";
import {
  applyComponentPatch,
  componentsOf,
  type EntryData,
  mapEntryReferences,
  nestedReference,
} from "./prefab_patches.ts";

/** Most nested Prefabs on one path (M04 §7.2 rule 4; bounds Stable ID length). */
export const MAX_PREFAB_NESTING = 8;

/** Where resolution reads Prefab documents. */
export interface PrefabSource {
  /**
   * The loaded, validated document, or the error to report: TAE7401 unknown, TAE7402 known but not
   * loaded, the load error (TAE7201, TAE7003, ...) for a failed one.
   */
  document(id: string): Readonly<PrefabDocument> | ToyArtError;
}

/** What resolution needs. */
export interface ResolvePrefabContext {
  readonly registry: RegistryView;
  readonly source: PrefabSource;
  /** `maxExpandedEntities` bounds the expansion (TAE7409). */
  readonly limits?: DocumentLimits;
  /** Leaf diff during Component migrations (default true). */
  readonly checkLeaves?: boolean;
}

/** Internal extension of a resolved Prefab: the flattened `renamed` map and the documents used. */
export interface ResolvedPrefabInternal extends ResolvedPrefab {
  /** Old child path -> new child path, nested Prefabs' maps included (prefixed). */
  readonly renamed: ReadonlyMap<string, string>;
  /** Every Prefab document of the chain (this one, bases, nested). */
  readonly documents: readonly string[];
  /** Nesting levels inside this Prefab, itself included (1 = no nested instances). */
  readonly height: number;
}

/** Resolution state shared by one top-level call. */
interface ResolveState {
  readonly ctx: ResolvePrefabContext;
  readonly limit: number;
  readonly memo: Map<string, ResolvedPrefabInternal>;
}

/**
 * Resolve a Prefab by Asset ID into its flat entry list. Throws TAE7401/TAE7402 (or the load error),
 * TAE7201 (migration or `$add` problems), TAE7403 cycles, TAE7404 nesting deeper than 8, TAE7405,
 * TAE7406, TAE7407 and TAE7409.
 */
export function resolvePrefab(id: string, ctx: ResolvePrefabContext): ResolvedPrefabInternal {
  const limits = ctx.limits ?? DEFAULT_DOCUMENT_LIMITS;
  const state: ResolveState = { ctx, limit: limits.maxExpandedEntities, memo: new Map() };
  return resolveInto(id, [], 1, state);
}

/**
 * Map a child path through a resolved Prefab's `renamed` map (longest renamed prefix wins):
 * with `"lid": "cover"`, "lid" -> "cover" and "lid/knob" -> "cover/knob". Saved Stable IDs
 * ("crate-1/lid") use the same function on the part after the instance id.
 */
export function mapRenamedPaths(prefab: ResolvedPrefab, path: string): string {
  const renamed = (prefab as Partial<ResolvedPrefabInternal>).renamed;
  if (renamed === undefined || renamed.size === 0) return path;
  let current = path;
  for (let guard = 0; guard <= renamed.size; guard++) {
    const segments = current.split("/");
    let mapped: string | null = null;
    for (let n = segments.length; n > 0; n--) {
      const prefix = segments.slice(0, n).join("/");
      const target = renamed.get(prefix);
      if (target !== undefined) {
        mapped = [target, ...segments.slice(n)].join("/");
        break;
      }
    }
    if (mapped === null || mapped === current) return current;
    current = mapped;
  }
  return current;
}

function resolveInto(
  id: string,
  stack: readonly string[],
  nesting: number,
  state: ResolveState,
): ResolvedPrefabInternal {
  const chain = [...stack, id];
  if (stack.includes(id)) throw worldErrors.prefabCycle({ chain });
  if (nesting > MAX_PREFAB_NESTING) throw worldErrors.prefabTooDeep({ chain });
  const cached = state.memo.get(id);
  if (cached !== undefined) {
    if (nesting + cached.height - 1 > MAX_PREFAB_NESTING) {
      throw worldErrors.prefabTooDeep({ chain });
    }
    return cached;
  }
  const document = state.ctx.source.document(id);
  if (!isPrefabDocument(document)) throw document;

  const problems: ValidationProblem[] = [];
  const variant = typeof document.base === "string" && document.base !== "";
  const migrated = migrateEntityEntries(
    document.entities as readonly Readonly<Record<string, unknown>>[],
    document.componentVersions,
    state.ctx.registry,
    problems,
    { modeOf: (entry) => entryMode(entry, variant), checkLeaves: state.ctx.checkLeaves },
  ).entries as readonly Readonly<Record<string, unknown>>[];
  if (problems.length > 0) {
    throw assetsErrors.invalidDocument({ assetId: id, count: problems.length }, problems);
  }

  const builder = new PrefabBuilder(id, chain, nesting, state);
  if (variant) {
    builder.adoptBase(resolveInto(document.base!, chain, nesting, state));
    for (const entry of migrated) builder.applyVariantEntry(entry, document.base!, problems);
  } else {
    migrated.forEach((entry, index) =>
      builder.addEntry(entry, index === 0 ? "" : String(entry.id))
    );
  }
  if (problems.length > 0) {
    throw assetsErrors.invalidDocument({ assetId: id, count: problems.length }, problems);
  }
  builder.addRenamed(document.renamed);
  builder.checkTree();
  const resolved = builder.result();
  state.memo.set(id, resolved);
  return resolved;
}

/** True when the source returned a document (not an error). */
function isPrefabDocument(value: unknown): value is Readonly<PrefabDocument> {
  return isRecord(value) && value.type === "prefab";
}

/** Builds one Prefab's flat list. */
class PrefabBuilder {
  readonly #entries: { path: string; prefab: string; data: EntryData }[] = [];
  /** Path -> index into #entries, extended lazily (entries are only appended). */
  readonly #indexOf = new Map<string, number>();
  #indexed = 0;
  readonly #renamed = new Map<string, string>();
  readonly #documents = new Set<string>();
  #height = 1;

  constructor(
    readonly id: string,
    readonly chain: readonly string[],
    readonly nesting: number,
    readonly state: ResolveState,
  ) {
    this.#documents.add(id);
  }

  /** Variant: start from the resolved base. */
  adoptBase(base: ResolvedPrefabInternal): void {
    for (const entry of base.entries) {
      this.#entries.push({
        path: entry.path,
        prefab: entry.prefab,
        data: { ...entry.data } as EntryData,
      });
    }
    for (const [from, to] of base.renamed) this.#renamed.set(from, to);
    for (const document of base.documents) this.#documents.add(document);
    this.#height = Math.max(this.#height, base.height);
  }

  /** Variant entry: a patch of a base entity, or an `$add`. */
  applyVariantEntry(
    entry: Readonly<Record<string, unknown>>,
    base: string,
    problems: ValidationProblem[],
  ): void {
    const entryId = String(entry.id);
    const path = entryId === "root" ? "" : entryId;
    const existing = this.#indexOfPath(path);
    if (isAddEntry(entry)) {
      if (existing >= 0) {
        problems.push({
          path: `entities<${entryId}>`,
          message: `TAE7201: base ${base} gained an entity "${entryId}"; rename the added entity`,
        });
        return;
      }
      this.addEntry(entry, path);
      return;
    }
    if (existing < 0) {
      throw worldErrors.prefabChildWithoutParent({ prefab: this.id, entry: entryId, base });
    }
    if (Object.hasOwn(entry, "parent")) {
      problems.push({
        path: `entities<${entryId}>.parent`,
        message: `TAE7201: variant patch entry "${entryId}" may not carry \`parent\``,
      });
    }
    const target = this.#entries[existing];
    target.data = applyComponentPatch(this.state.ctx.registry, target.data, componentsOf(entry));
  }

  /** A plain entry or a nested instance at `path` ("" = the root). */
  addEntry(entry: Readonly<Record<string, unknown>>, path: string): void {
    if (!isInstanceEntry(entry)) {
      this.#count(1);
      this.#entries.push({ path, prefab: this.id, data: componentsOf(entry) });
      return;
    }
    const nestedId = String(entry.$prefab);
    const nested = resolveInto(nestedId, this.chain, this.nesting + 1, this.state);
    this.#count(nested.entries.length);
    const overrides = overridesOf(entry, nested);
    for (const child of nested.entries) {
      const childPath = joinPath(path, child.path);
      let data = mapEntryReferences(
        this.state.ctx.registry,
        child.data as EntryData,
        (ref) => nestedReference(ref, path),
      );
      if (child.path === "") {
        data = applyComponentPatch(this.state.ctx.registry, data, componentsOf(entry));
      }
      const patch = overrides.get(child.path);
      if (patch !== undefined) data = applyComponentPatch(this.state.ctx.registry, data, patch);
      this.#entries.push({ path: childPath, prefab: child.prefab, data });
    }
    for (const [from, to] of nested.renamed) {
      this.#renamed.set(joinPath(path, from), joinPath(path, to));
    }
    for (const document of nested.documents) this.#documents.add(document);
    this.#height = Math.max(this.#height, nested.height + 1);
  }

  /** This Prefab's own `renamed` map. */
  addRenamed(renamed: Readonly<Record<string, string>> | undefined): void {
    if (renamed === undefined) return;
    for (const from of Object.keys(renamed)) this.#renamed.set(from, renamed[from]);
  }

  /**
   * Every non-root entity reaches the root through `parent` (TAE7406). Linear time: each path's
   * answer is remembered, so a long parent chain is walked once (D16).
   */
  checkTree(): void {
    const byPath = new Map<string, EntryData>();
    for (const entry of this.#entries) byPath.set(entry.path, entry.data);
    const reaches = new Map<string, boolean>([["", true]]);
    for (const entry of this.#entries) {
      const walked: string[] = [];
      let path: string | undefined = entry.path;
      let ok = false;
      while (path !== undefined) {
        const known = reaches.get(path);
        if (known !== undefined) {
          ok = known;
          break;
        }
        reaches.set(path, false); // a cycle back to this path, or a missing parent, fails
        walked.push(path);
        path = parentPathOf(byPath.get(path));
      }
      for (const step of walked) reaches.set(step, ok);
      if (!ok) {
        throw worldErrors.prefabChildWithoutParent({ prefab: this.id, entry: entry.path });
      }
    }
  }

  result(): ResolvedPrefabInternal {
    return {
      id: this.id,
      entries: this.#entries.map((entry): ResolvedEntry => ({
        path: entry.path,
        prefab: entry.prefab,
        data: entry.data,
      })),
      renamed: this.#renamed,
      documents: [...this.#documents].sort(),
      height: this.#height,
    };
  }

  /** Index of the entry at `path` (-1 when none), in constant time per lookup. */
  #indexOfPath(path: string): number {
    for (; this.#indexed < this.#entries.length; this.#indexed++) {
      const entryPath = this.#entries[this.#indexed].path;
      if (!this.#indexOf.has(entryPath)) this.#indexOf.set(entryPath, this.#indexed);
    }
    return this.#indexOf.get(path) ?? -1;
  }

  /** TAE7409 before allocating `more` entries past the limit. */
  #count(more: number): void {
    if (this.#entries.length + more > this.state.limit) {
      throw worldErrors.prefabExpansionTooLarge({
        prefab: this.chain[0],
        limit: this.state.limit,
        chain: this.chain,
      });
    }
  }
}

/** The entry path `data`'s `parent` names ("" for the root); undefined when it names none. */
function parentPathOf(data: EntryData | undefined): string | undefined {
  const parent = data?.parent;
  const ref = isRecord(parent) ? parent.entity : undefined;
  if (typeof ref !== "string" || ref.startsWith("/")) return undefined;
  return ref === "root" ? "" : ref;
}

/** "" + "lid" -> "lid"; "gear" + "" -> "gear"; "gear" + "arm" -> "gear/arm". */
export function joinPath(base: string, child: string): string {
  if (base === "") return child;
  return child === "" ? base : `${base}/${child}`;
}

/** An instance's `$overrides`, keyed by the nested Prefab's current child paths (TAE7407). */
function overridesOf(
  entry: Readonly<Record<string, unknown>>,
  nested: ResolvedPrefabInternal,
): Map<string, EntryData> {
  const out = new Map<string, EntryData>();
  const overrides = entry.$overrides;
  if (!isRecord(overrides)) return out;
  const paths = nested.entries.map((child) => child.path).filter((path) => path !== "");
  const known = new Set(paths);
  for (const key of Object.keys(overrides)) {
    const path = mapRenamedPaths(nested, key);
    if (!known.has(path)) {
      throw worldErrors.overrideTargetUnknown({
        path: key,
        prefab: nested.id,
        candidates: didYouMean(key, paths),
      });
    }
    const patch = overrides[key];
    if (isRecord(patch)) out.set(path, patch as EntryData);
  }
  return out;
}
