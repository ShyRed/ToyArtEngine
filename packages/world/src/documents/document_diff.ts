/**
 * Document diffs (M08 §12.3, EDT-13): what changed between two versions of a Level or Prefab
 * document, by entry id and Component path, for the editor's conflict dialog.
 *
 * @module
 */

import type { DocumentEnvelope } from "@toyart/assets";
import { flatten, type FlatValues, sameValue } from "./flat_values.ts";

/** One change between two document versions. */
export type DocumentChange =
  | { readonly kind: "entryAdded"; readonly id: string }
  | { readonly kind: "entryRemoved"; readonly id: string }
  | { readonly kind: "entryMoved"; readonly id: string; readonly from: number; readonly to: number }
  | {
    readonly kind: "valueChanged";
    readonly id: string | null;
    readonly path: string;
    readonly before: unknown;
    readonly after: unknown;
  };

/** An entity entry as the diff sees it. */
interface Entry {
  readonly id: string;
  readonly [key: string]: unknown;
}

/**
 * Changes from `before` to `after` (entries by id; `id: null` for envelope/settings paths).
 *
 * Paths are dotted key paths ("settings.killPlaneY", "mesh.color", "$overrides.lid.mesh.color");
 * arrays are compared whole; a value that is absent on one side is `undefined` there. Order:
 * envelope changes, removed entries, added entries, moved entries (the fewest moves that explain the
 * new order, with their indices in `before` and `after`), then value changes in `after` order.
 */
export function diffDocuments(
  before: DocumentEnvelope,
  after: DocumentEnvelope,
): readonly DocumentChange[] {
  const changes: DocumentChange[] = [];
  changes.push(...valueChanges(null, flatten(envelopeOf(before)), flatten(envelopeOf(after))));

  const beforeEntries = entriesOf(before);
  const afterEntries = entriesOf(after);
  const beforeById = new Map(beforeEntries.map((entry, index) => [entry.id, { entry, index }]));
  const afterById = new Map(afterEntries.map((entry, index) => [entry.id, { entry, index }]));
  for (const entry of beforeEntries) {
    if (!afterById.has(entry.id)) changes.push({ kind: "entryRemoved", id: entry.id });
  }
  for (const entry of afterEntries) {
    if (!beforeById.has(entry.id)) changes.push({ kind: "entryAdded", id: entry.id });
  }
  const common = afterEntries.filter((entry) => beforeById.has(entry.id));
  const stay = longestIncreasing(common.map((entry) => beforeById.get(entry.id)!.index));
  common.forEach((entry, index) => {
    if (stay.has(index)) return;
    const from = beforeById.get(entry.id)!.index;
    changes.push({ kind: "entryMoved", id: entry.id, from, to: afterById.get(entry.id)!.index });
  });
  for (const entry of common) {
    const previous = beforeById.get(entry.id)!.entry;
    changes.push(
      ...valueChanges(entry.id, flatten(withoutId(previous)), flatten(withoutId(entry))),
    );
  }
  return changes;
}

/** `valueChanged` items for every leaf path that differs between two flat maps. */
export function valueChanges(
  id: string | null,
  before: FlatValues,
  after: FlatValues,
): DocumentChange[] {
  const out: DocumentChange[] = [];
  const keys = new Set([...before.keys(), ...after.keys()]);
  for (const key of keys) {
    const a = before.get(key);
    const b = after.get(key);
    if (a !== undefined && b !== undefined && sameValue(a.value, b.value)) continue;
    out.push({
      kind: "valueChanged",
      id,
      path: (a ?? b)!.path.join("."),
      before: a?.value,
      after: b?.value,
    });
  }
  return out;
}

/** The document without `entities` (envelope, settings and other top-level keys). */
export function envelopeOf(document: DocumentEnvelope): Record<string, unknown> {
  const { entities: _entities, ...rest } = document as unknown as Record<string, unknown>;
  return rest;
}

/** The entity entries of a document ([] when it has none). */
export function entriesOf(document: DocumentEnvelope): readonly Entry[] {
  const entities = (document as unknown as { entities?: unknown }).entities;
  return Array.isArray(entities) ? entities as Entry[] : [];
}

/** An entry without its `id`. */
export function withoutId(entry: Entry): Record<string, unknown> {
  const { id: _id, ...rest } = entry;
  return rest;
}

/** Indices (into `values`) of one longest strictly increasing subsequence. */
function longestIncreasing(values: readonly number[]): Set<number> {
  const tails: number[] = [];
  const previous: number[] = new Array(values.length).fill(-1);
  for (let i = 0; i < values.length; i++) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[tails[middle]] < values[i]) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[i] = tails[low - 1];
    tails[low] = i;
  }
  const out = new Set<number>();
  for (let i = tails.length === 0 ? -1 : tails[tails.length - 1]; i !== -1; i = previous[i]) {
    out.add(i);
  }
  return out;
}
