/**
 * Asset references of loaded documents for the document step of `assets:import` (M04 §10.3,
 * §11.2 step 6, AST-16): `deps` (preloaded dependencies) and `links` (checked, never preloaded)
 * from the schema walk, alias resolution (TAE7013) and the `--migrate` rewrite of former IDs.
 *
 * @module
 */

import type { DocumentFormat } from "@toyart/assets";
import type { RegistryView } from "@toyart/core";
import { forEachDocumentAssetId } from "../../packages/world/src/entities/document_data.ts";
import { documentAssetReferences } from "../../packages/world/src/level/level_dependencies.ts";

/** Direct references of one document, sorted and unique; an ID is never in both lists. */
export interface DocumentReferences {
  readonly deps: readonly string[];
  readonly links: readonly string[];
}

/** Envelope keys that name the document itself, never a reference. */
const SELF_KEYS: ReadonlySet<string> = new Set(["$schema", "id", "formerIds"]);

/** UTF-16 code-unit order (never locale order). */
function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** True for a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * `deps` and `links` of a loaded document (§10.3): every `assetId` string of the format's `fields`
 * (`dependency: false` ones are links), the format's own `dependencies` (`$prefab` keys, a Prefab's
 * `base`), and for documents with entity entries every `assetId` string of their Component data
 * (Component schemas from `registry`). The document's own `id` and `formerIds` are not references.
 */
export function documentReferences(
  format: DocumentFormat<unknown>,
  body: Readonly<Record<string, unknown>>,
  registry: RegistryView,
): DocumentReferences {
  const deps = new Set<string>();
  const links = new Set<string>();
  forEachDocumentAssetId(format.fields, body, (id, dependency) => {
    (dependency ? deps : links).add(id);
  });
  for (const id of format.dependencies?.(body, { registry }) ?? []) deps.add(id);
  if (Array.isArray(body.entities)) {
    const entities = documentAssetReferences(body.entities, registry);
    for (const id of entities.deps) deps.add(id);
    for (const id of entities.links) links.add(id);
  }
  for (const id of deps) links.delete(id);
  return { deps: [...deps].sort(byCodeUnits), links: [...links].sort(byCodeUnits) };
}

/** Former ID -> current ID, from manifest `aliases` and document `formerIds`. */
export type AliasMap = ReadonlyMap<string, string>;

/**
 * The alias map of a manifest-to-be: every alias of every entry, unless the alias is itself a
 * current ID (the current Asset wins) or a second entry claims it (the first, by ID order, wins).
 */
export function aliasMap(
  entries: Readonly<Record<string, { readonly aliases?: readonly string[] }>>,
): AliasMap {
  const owners = new Map<string, string>();
  for (const id of Object.keys(entries).sort(byCodeUnits)) {
    for (const alias of entries[id].aliases ?? []) {
      if (!owners.has(alias) && !Object.hasOwn(entries, alias)) owners.set(alias, id);
    }
  }
  return owners;
}

/**
 * `--migrate`: a copy of `body` in which every string value equal to a former ID is replaced by the
 * current ID (schema-free, so Component fields, `$prefab` and `base` alike); the document's own
 * `$schema`, `id` and `formerIds` stay as they are. Object keys are never rewritten.
 */
export function rewriteAliases(
  body: Readonly<Record<string, unknown>>,
  aliases: AliasMap,
): Record<string, unknown> {
  const rewrite = (value: unknown): unknown => {
    if (typeof value === "string") return aliases.get(value) ?? value;
    if (Array.isArray(value)) return value.map(rewrite);
    if (!isRecord(value)) return value;
    const out: Record<string, unknown> = {};
    // Loaded documents are normalized: they never hold the keys "__proto__", "constructor" or
    // "prototype" (D16), so plain assignment is safe.
    for (const key of Object.keys(value)) out[key] = rewrite(value[key]);
    return out;
  };
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(body)) {
    out[key] = SELF_KEYS.has(key) ? body[key] : rewrite(body[key]);
  }
  return out;
}

/**
 * Paths of every string value equal to `target` inside `value` (M01 path style:
 * `entities[3].levelPortal.level`), skipping the document's own `id` and `formerIds`.
 */
export function pathsOfString(value: unknown, target: string): string[] {
  const found: string[] = [];
  const visit = (item: unknown, path: string, top: boolean): void => {
    if (item === target) found.push(path);
    else if (Array.isArray(item)) item.forEach((child, i) => visit(child, `${path}[${i}]`, false));
    else if (isRecord(item)) {
      for (const key of Object.keys(item)) {
        if (top && SELF_KEYS.has(key)) continue;
        visit(item[key], path === "" ? key : `${path}.${key}`, false);
      }
    }
  };
  visit(value, "", true);
  return found;
}
