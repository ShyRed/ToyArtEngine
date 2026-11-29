/**
 * Component maps of Prefab layers (M04 §7.2): patches merge Component data field-wise (core
 * mergeData semantics, `null` clears an optional field), a Component set to `null` is removed, and
 * references are rewritten when a nested Prefab's entries move into the enclosing Prefab or Level.
 * Internal module.
 *
 * @module
 */

import type { RegistryView } from "@toyart/core";
import {
  isRecord,
  mapDocumentReferences,
  mergeDocumentData,
  setOwn,
} from "../entities/document_data.ts";
import { isComponentKey } from "../entities/migrate_entity_entries.ts";

/** Component name -> compact document-form data (no `id`, no `$` keys). */
export type EntryData = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** The Component keys of an entry (or patch map), unchanged; `null` values are kept for patches. */
export function componentsOf(entry: Readonly<Record<string, unknown>>): EntryData {
  const out: Record<string, Readonly<Record<string, unknown>>> = {};
  for (const key of Object.keys(entry)) {
    if (!isComponentKey(key)) continue;
    const value = entry[key];
    if (value === null || isRecord(value)) setOwn(out, key, value);
  }
  return out;
}

/** `patch` applied over `data`: `null` removes a Component, objects merge field-wise. */
export function applyComponentPatch(
  registry: RegistryView,
  data: EntryData,
  patch: Readonly<Record<string, unknown>>,
): EntryData {
  const out: Record<string, Readonly<Record<string, unknown>>> = { ...data };
  for (const name of Object.keys(patch)) {
    const value = patch[name];
    if (value === null) {
      delete out[name];
      continue;
    }
    const component = registry.component(name);
    if (component === undefined || !isRecord(value)) continue; // reported by validation
    setOwn(
      out,
      name,
      mergeDocumentData(component, Object.hasOwn(out, name) ? out[name] : undefined, value),
    );
  }
  return out;
}

/** Every reference string of `data` replaced by `map(ref)`. */
export function mapEntryReferences(
  registry: RegistryView,
  data: EntryData,
  map: (ref: string) => string | null,
): EntryData {
  const out: Record<string, Readonly<Record<string, unknown>>> = {};
  for (const name of Object.keys(data)) {
    const component = registry.component(name);
    setOwn(
      out,
      name,
      component === undefined
        ? data[name]
        : mapDocumentReferences(component.fields, data[name], map),
    );
  }
  return out;
}

/**
 * A nested Prefab's local reference seen from the enclosing Prefab, where the nested instance sits
 * at `at` ("" when the instance is the enclosing root): "root" -> `at` (or "root"), "lid" ->
 * "<at>/lid"; absolute "/x" stays.
 */
export function nestedReference(ref: string, at: string): string {
  if (ref.startsWith("/")) return ref;
  if (at === "") return ref;
  return ref === "root" ? at : `${at}/${ref}`;
}
