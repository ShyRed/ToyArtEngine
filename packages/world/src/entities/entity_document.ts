/**
 * Entity entries in documents (M04 §5.1, §5.2): one Entity of a Level, Prefab, Save or World dump,
 * flat like SpawnData, with the reserved keys `id`, `$prefab`, `$add` and `$overrides`.
 *
 * @module
 */

import type { ComponentName, ComponentTypes, EntityId } from "@toyart/core";

/** A reference in a document: a Stable ID, "~<n>" (local, machine-written), or "/<id>" (absolute, inside Prefabs). */
export type EntityRef = string;

/** Component data in document form: EntityId -> EntityRef, every field optional (compact). */
export type DocumentData<T> = T extends EntityId ? EntityRef | null
  : T extends readonly (infer I)[] ? DocumentData<I>[]
  : T extends object ? { [K in keyof T]?: DocumentData<T[K]> }
  : T;

/** Patches for one Entity: a Component key -> data to merge, or null to remove that Component (instances only). */
export type ComponentPatchDocument = {
  readonly [K in ComponentName]?: DocumentData<ComponentTypes[K]> | null;
};

/** One Entity in a Level, Prefab or dump: flat, like SpawnData, plus reserved keys. */
export type EntityDocument =
  & {
    /**
     * Levels, Prefabs: required entry id, one segment (ENTRY_ID_PATTERN, §4.3). Saves and dumps: the
     * Entity's full Stable ID, or "~<n>" for Entities without a uid.
     */
    readonly id: string;
    /** Makes this entry a Prefab instance (§7): the Prefab's Asset ID. */
    readonly $prefab?: string;
    /** Prefab Variant entries only: this entry adds an entity the base does not have (§7.2). */
    readonly $add?: true;
    /** Instance only: child path ("lid", "gear/arm") -> patches. */
    readonly $overrides?: Readonly<Record<string, ComponentPatchDocument>>;
  }
  & ComponentPatchDocument;

/** The reserved entry keys of M04 (`$children` is reserved for a later syntax and rejected). */
export const RESERVED_ENTRY_KEYS: readonly string[] = Object.freeze([
  "id",
  "$prefab",
  "$add",
  "$overrides",
]);
