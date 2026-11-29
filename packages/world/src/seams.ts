/**
 * Internal seams of `@toyart/world` fixed by stream 0 (M04 §18.2): the resolved form of a Level
 * that loading, hot apply and the importer's cross-document check share.
 *
 * @module
 */

import type { LevelDocument } from "./level/level_document.ts";

/** A Level document after Prefab expansion and reference checks (refs still strings). */
export interface ResolvedLevel {
  readonly document: Readonly<LevelDocument>;
  /** Flat, Prefab-expanded entries in spawn order; refs still strings. */
  readonly entries: readonly ResolvedLevelEntry[];
  readonly scriptName: string | null;
  readonly dependencies: readonly string[];
}

/** One spawnable entry of a {@link ResolvedLevel}. */
export interface ResolvedLevelEntry {
  readonly uid: string;
  /** unresolved: true for the placeholder Entity of a missing or failed Prefab (§6.5). */
  readonly prefabInstance:
    | { readonly prefab: string; readonly path: string; readonly unresolved?: true }
    | null;
  /** Document form, current Component versions (every layer migrated before merging, §7.2), complete after merges. */
  readonly data: Readonly<Record<string, unknown>>;
  /** Error path: "entities[3]<prefab.toy-crate#lid>". */
  readonly source: string;
}
