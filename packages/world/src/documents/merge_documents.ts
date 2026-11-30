/**
 * Three-way merge of Level and Prefab documents (M08 §12.3, EDT-13, ADR 0066): the editor's answer
 * to a stale-revision save. The server stores revisions; the client merges, because merging needs
 * entry ids and Component paths.
 *
 * @module
 */

import type { DocumentEnvelope } from "@toyart/assets";
import { entriesOf, envelopeOf, withoutId } from "./document_diff.ts";
import { type FlatLeaf, flatten, type FlatValues, sameValue, unflatten } from "./flat_values.ts";

/** One path both sides changed differently; `merged` keeps `ours` there. */
export interface MergeConflict {
  /** Entry id, or null for envelope/settings paths. */
  readonly id: string | null;
  /** Dotted path inside the entry or envelope; "" for a whole entry (removed on one side). */
  readonly path: string;
  /** Our value (undefined when we removed it). */
  readonly ours: unknown;
  /** Their value (undefined when they removed it). */
  readonly theirs: unknown;
}

/** What {@link mergeDocuments} returns. */
export interface MergeResult<D> {
  readonly merged: D;
  readonly conflicts: readonly MergeConflict[];
}

/** Envelope keys merged by rule instead of path by path. */
const RULE_KEYS = new Set(["entities", "componentVersions", "retiredIds"]);

/**
 * Three-way merge by entry id and Component path. Non-overlapping changes combine; the same path
 * changed differently is a conflict and `merged` keeps `ours` there. Entry order: theirs, then
 * our added entries in our order.
 *
 * Details: leaves are compared as JSON (arrays whole). An entry one side removed and the other
 * changed is a conflict on path "" (ours wins: removed or kept). `componentVersions` is the union
 * of both sides (the higher version per Component); `retiredIds` is the union of all three minus
 * ids the merged document still uses.
 */
export function mergeDocuments<D extends DocumentEnvelope>(
  base: D,
  ours: D,
  theirs: D,
): MergeResult<D> {
  const conflicts: MergeConflict[] = [];
  const envelope = unflatten(mergeFlat(
    null,
    flatten(ruleFree(envelopeOf(base))),
    flatten(ruleFree(envelopeOf(ours))),
    flatten(ruleFree(envelopeOf(theirs))),
    conflicts,
  ));
  const entities = mergeEntries(base, ours, theirs, conflicts);
  const merged: Record<string, unknown> = envelope;
  const versions = mergedVersions(ours, theirs);
  if (versions !== undefined) merged.componentVersions = versions;
  const used = new Set(entities.map((entry) => String(entry.id)));
  const retired = new Set<string>();
  for (const document of [base, ours, theirs]) {
    const ids = (document as unknown as { retiredIds?: readonly string[] }).retiredIds ?? [];
    for (const id of ids) if (!used.has(id)) retired.add(id);
  }
  if (retired.size > 0) merged.retiredIds = [...retired].sort();
  merged.entities = entities;
  return { merged: merged as unknown as D, conflicts };
}

/** The entity entries, merged by id (order: theirs, then ours-only in our order). */
function mergeEntries(
  base: DocumentEnvelope,
  ours: DocumentEnvelope,
  theirs: DocumentEnvelope,
  conflicts: MergeConflict[],
): Record<string, unknown>[] {
  const baseById = new Map(entriesOf(base).map((entry) => [entry.id, entry]));
  const ourById = new Map(entriesOf(ours).map((entry) => [entry.id, entry]));
  const theirById = new Map(entriesOf(theirs).map((entry) => [entry.id, entry]));
  const out: Record<string, unknown>[] = [];
  for (const their of entriesOf(theirs)) {
    const id = their.id;
    const original = baseById.get(id);
    const our = ourById.get(id);
    if (our !== undefined) {
      const leaves = mergeFlat(
        id,
        flatten(original === undefined ? {} : withoutId(original)),
        flatten(withoutId(our)),
        flatten(withoutId(their)),
        conflicts,
      );
      out.push({ id, ...unflatten(leaves) });
    } else if (original === undefined) {
      out.push(structuredClone(their)); // they added it
    } else if (!sameValue(original, their)) {
      // We removed what they changed: ours wins (removed).
      conflicts.push({ id, path: "", ours: undefined, theirs: their });
    }
  }
  for (const our of entriesOf(ours)) {
    const id = our.id;
    if (theirById.has(id)) continue;
    const original = baseById.get(id);
    if (original === undefined) {
      out.push(structuredClone(our)); // we added it
    } else if (!sameValue(original, our)) {
      // They removed what we changed: ours wins (kept).
      conflicts.push({ id, path: "", ours: our, theirs: undefined });
      out.push(structuredClone(our));
    }
  }
  return out;
}

/**
 * Leaf-wise three-way merge: equal sides, or one side unchanged from base, merge silently; else a
 * conflict, keeping ours. Leaves come in their order, then ours-only leaves.
 */
function mergeFlat(
  id: string | null,
  base: FlatValues,
  ours: FlatValues,
  theirs: FlatValues,
  conflicts: MergeConflict[],
): FlatLeaf[] {
  const out: FlatLeaf[] = [];
  const keys = [...new Set([...theirs.keys(), ...ours.keys(), ...base.keys()])];
  for (const key of keys) {
    const b = base.get(key);
    const o = ours.get(key);
    const t = theirs.get(key);
    let pick: FlatLeaf | undefined;
    if (same(o, t) || same(t, b)) {
      pick = o;
    } else if (same(o, b)) {
      pick = t;
    } else {
      pick = o;
      conflicts.push({ id, path: (o ?? t)!.path.join("."), ours: o?.value, theirs: t?.value });
    }
    if (pick !== undefined) out.push(pick);
  }
  return out;
}

/** Same leaf, both absent counting as equal. */
function same(a: FlatLeaf | undefined, b: FlatLeaf | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return sameValue(a.value, b.value);
}

/** The envelope without the keys merged by rule. */
function ruleFree(envelope: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(envelope)) if (!RULE_KEYS.has(key)) out[key] = envelope[key];
  return out;
}

/** Union of both sides' componentVersions, the higher version per Component; undefined when neither has one. */
function mergedVersions(
  ours: DocumentEnvelope,
  theirs: DocumentEnvelope,
): Record<string, number> | undefined {
  const a = (ours as unknown as { componentVersions?: Record<string, number> }).componentVersions;
  const b = (theirs as unknown as { componentVersions?: Record<string, number> }).componentVersions;
  if (a === undefined && b === undefined) return undefined;
  const out: Record<string, number> = {};
  for (const name of [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].sort()) {
    out[name] = Math.max(a?.[name] ?? 0, b?.[name] ?? 0);
  }
  return out;
}
