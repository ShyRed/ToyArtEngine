/**
 * Asset dependencies of Level and Prefab documents (AST-16, M04 §6.5, §10.3): every `$prefab` key
 * (and a variant's `base`, added by the Prefab format), plus every `assetId` string field of the
 * entries' Component data found by the schema walk (`dependency: false` fields are links, never
 * preloaded). Internal module.
 *
 * @module
 */

import type { RegistryView } from "@toyart/core";
import { forEachDocumentAssetId, isRecord } from "../entities/document_data.ts";
import { isComponentKey } from "../entities/migrate_entity_entries.ts";

/** The `$prefab` Asset IDs of an entry list (unsorted, may repeat). */
export function documentEntryDependencies(entities: unknown): string[] {
  const out: string[] = [];
  if (!Array.isArray(entities)) return out;
  for (const entry of entities) {
    if (isRecord(entry) && typeof entry.$prefab === "string") out.push(entry.$prefab);
  }
  return out;
}

/** Direct dependencies and links of an entry list through the Component schemas, sorted and unique. */
export function documentAssetReferences(
  entities: unknown,
  registry: RegistryView,
): { readonly deps: readonly string[]; readonly links: readonly string[] } {
  const deps = new Set(documentEntryDependencies(entities));
  const links = new Set<string>();
  const visitMap = (map: Readonly<Record<string, unknown>>) => {
    for (const key of Object.keys(map)) {
      const value = map[key];
      const component = isComponentKey(key) ? registry.component(key) : undefined;
      if (component === undefined || !isRecord(value)) continue;
      forEachDocumentAssetId(component.fields, value, (id, dependency) => {
        (dependency ? deps : links).add(id);
      });
    }
  };
  if (Array.isArray(entities)) {
    for (const entry of entities) {
      if (!isRecord(entry)) continue;
      visitMap(entry);
      const overrides = entry.$overrides;
      if (isRecord(overrides)) {
        for (const patch of Object.values(overrides)) if (isRecord(patch)) visitMap(patch);
      }
    }
  }
  for (const id of deps) links.delete(id);
  return { deps: [...deps].sort(), links: [...links].sort() };
}
