/**
 * The conflict dialog model (EDT-13, M08 §12.3): what changed on the server and here since the
 * base revision, the three-way merge, and the document each choice produces.
 *
 * Pure: no DOM and no I/O. The dialog (`conflict_dialog.tsx`) renders it and the save controller
 * runs the chosen path.
 *
 * @module
 */

import type { LevelDocument } from "@toyart/world";
import type { DocumentChange, DocumentTools, MergeConflict, MergeResult } from "./content_tools.ts";

/** The changes of one entry (`id`) or of the envelope and settings (`id: null`). */
export interface ChangeGroup {
  readonly id: string | null;
  readonly changes: readonly DocumentChange[];
}

/** Everything the conflict dialog shows. */
export interface ConflictModel {
  readonly documentId: string;
  /** The document our edits started from. */
  readonly base: LevelDocument;
  /** Our document (the Edit State as it would be saved). */
  readonly ours: LevelDocument;
  readonly oursText: string;
  /** The server's current document and revision. */
  readonly theirs: LevelDocument;
  readonly theirsRevision: string;
  /** Theirs against our base, grouped by entry. */
  readonly theirChanges: readonly ChangeGroup[];
  /** Ours against our base, grouped by entry. */
  readonly ourChanges: readonly ChangeGroup[];
  /** The three-way merge; `merged` keeps ours at every conflict. */
  readonly merge: MergeResult<LevelDocument>;
}

/** Per conflict (by index in `merge.conflicts`): keep ours or take theirs. Missing = ours. */
export type ConflictChoice = "mine" | "theirs";

/** Groups changes by entry id, envelope changes (`id: null`) first, then in first-seen order. */
export function groupChanges(changes: readonly DocumentChange[]): readonly ChangeGroup[] {
  const groups = new Map<string | null, DocumentChange[]>();
  groups.set(null, []);
  for (const change of changes) {
    const id = change.id;
    const list = groups.get(id);
    if (list === undefined) groups.set(id, [change]);
    else list.push(change);
  }
  return [...groups].filter(([, list]) => list.length > 0).map(([id, list]) => ({
    id,
    changes: list,
  }));
}

/** Builds the dialog model from the three documents. */
export function createConflictModel(
  tools: DocumentTools,
  input: {
    readonly documentId: string;
    readonly base: LevelDocument;
    readonly ours: LevelDocument;
    readonly oursText: string;
    readonly theirs: LevelDocument;
    readonly theirsRevision: string;
  },
): ConflictModel {
  return {
    ...input,
    theirChanges: groupChanges(tools.diffDocuments(input.base, input.theirs)),
    ourChanges: groupChanges(tools.diffDocuments(input.base, input.ours)),
    merge: tools.mergeDocuments(input.base, input.ours, input.theirs),
  };
}

/** The merged document with every conflict resolved by `choices` (missing choices keep mine). */
export function resolveMerge(
  model: ConflictModel,
  choices: ReadonlyMap<number, ConflictChoice>,
): LevelDocument {
  let document = model.merge.merged;
  model.merge.conflicts.forEach((conflict, index) => {
    if (choices.get(index) !== "theirs") return;
    document = conflict.id !== null && conflict.path === ""
      ? withTheirEntry(document, conflict, model.theirs)
      : withConflictValue(document, conflict);
  });
  return document;
}

/** Path segments of a merge path: "a.b[2].c" -> ["a", "b", 2, "c"]. */
export function pathSegments(path: string): readonly (string | number)[] {
  const segments: (string | number)[] = [];
  for (const part of path.split(".")) {
    if (part === "") continue;
    const match = /^([^[\]]*)((\[\d+\])*)$/.exec(part);
    if (match === null) {
      segments.push(part);
      continue;
    }
    if (match[1] !== "") segments.push(match[1]);
    for (const index of match[2].matchAll(/\[(\d+)\]/g)) segments.push(Number(index[1]));
  }
  return segments;
}

/**
 * `document` with theirs taken for a whole-entry conflict (path "", one side removed the entry,
 * the other changed it): theirs removed it, so it goes; or theirs kept it, so their entry comes
 * back (replacing ours when present), placed after the entry that precedes it in theirs' order,
 * first when nothing does.
 */
function withTheirEntry(
  document: LevelDocument,
  conflict: MergeConflict,
  theirs: LevelDocument | undefined,
): LevelDocument {
  const id = conflict.id;
  const rest = document.entities.filter((entry) => entry.id !== id);
  if (conflict.theirs === undefined) return { ...document, entities: rest };
  const entry = conflict.theirs as LevelDocument["entities"][number];
  const theirOrder = theirs?.entities.map((candidate) => candidate.id) ?? [];
  const at = theirOrder.indexOf(id!);
  let insertAt = rest.length;
  if (at >= 0) {
    insertAt = 0;
    for (let i = at - 1; i >= 0; i--) {
      const previous = rest.findIndex((candidate) => candidate.id === theirOrder[i]);
      if (previous >= 0) {
        insertAt = previous + 1;
        break;
      }
    }
  }
  return { ...document, entities: [...rest.slice(0, insertAt), entry, ...rest.slice(insertAt)] };
}

/** `document` with theirs written at the conflict's path (undefined removes the key). */
function withConflictValue(document: LevelDocument, conflict: MergeConflict): LevelDocument {
  const segments = pathSegments(conflict.path);
  if (conflict.id === null) {
    return setIn(document, segments, conflict.theirs) as LevelDocument;
  }
  const entities = document.entities.map((entry) =>
    entry.id === conflict.id ? setIn(entry, segments, conflict.theirs) as typeof entry : entry
  );
  return { ...document, entities };
}

/** A copy of `target` with `value` at `segments` (copy on write; undefined deletes). */
function setIn(target: unknown, segments: readonly (string | number)[], value: unknown): unknown {
  if (segments.length === 0) return value;
  const [head, ...rest] = segments;
  if (typeof head === "number") {
    const list = Array.isArray(target) ? [...target] : [];
    list[head] = setIn(list[head], rest, value);
    return list;
  }
  const record: Record<string, unknown> = typeof target === "object" && target !== null &&
      !Array.isArray(target)
    ? { ...target as Record<string, unknown> }
    : {};
  const next = setIn(record[head], rest, value);
  if (next === undefined) delete record[head];
  else record[head] = next;
  return record;
}
