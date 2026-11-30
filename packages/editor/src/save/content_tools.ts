/**
 * The command factories and document functions the content tools build on, gathered in one
 * object so every flow takes them as a parameter (tests pass fakes or the real functions).
 *
 * They come from other parts of M08: the Editor Command factories of `src/commands/` (§5) and the
 * `@toyart/world` additions for diffs, merges, Stable IDs and Prefabs (§5.1, §11, §12.3). The
 * editor installs the real ones once at start ({@link installContentTools}); panels read them with
 * {@link contentTools}.
 *
 * @module
 */

import type { DocumentEnvelope } from "@toyart/assets";
import type { World } from "@toyart/core";
import type { EntityDocument, PrefabDocument } from "@toyart/world";
import type { EditorCommandLike, LevelSettingsV3 } from "./seams.ts";

/** `DocumentChange` (§12.3). */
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

/** `MergeConflict` (§12.3). */
export interface MergeConflict {
  readonly id: string | null;
  readonly path: string;
  readonly ours: unknown;
  readonly theirs: unknown;
}

/** `MergeResult` (§12.3). */
export interface MergeResult<D> {
  readonly merged: D;
  readonly conflicts: readonly MergeConflict[];
}

/** Document functions of `@toyart/world` (§12.3). */
export interface DocumentTools {
  diffDocuments(before: DocumentEnvelope, after: DocumentEnvelope): readonly DocumentChange[];
  mergeDocuments<D extends DocumentEnvelope>(base: D, ours: D, theirs: D): MergeResult<D>;
}

/** Prefab functions of `@toyart/world` (§11) and `allocateStableId` (§5.1). */
export interface PrefabTools {
  allocateStableId(world: World, base: string, reserved?: ReadonlySet<string>): string;
  prefabDocumentFromWorld(
    world: World,
    rootUid: string,
    options: { readonly base: PrefabDocument | null; readonly name?: string },
  ): PrefabDocument;
  instanceOverrides(world: World, instanceUid: string): EntityDocument;
  applyOverridesToPrefab(prefab: PrefabDocument, overrides: EntityDocument): PrefabDocument;
}

/** The Editor Command factories of `src/commands/` (§5) the content tools use. */
export interface CommandFactories {
  setFieldCommand(uid: string, component: string, path: string, value: unknown): EditorCommandLike;
  setComponentCommand(uid: string, component: string, data: unknown | undefined): EditorCommandLike;
  spawnEntitiesCommand(entries: readonly EntityDocument[], label?: string): EditorCommandLike;
  despawnEntitiesCommand(uids: readonly string[]): EditorCommandLike;
  reparentCommand(uid: string, parentUid: string | null): EditorCommandLike;
  setLevelSettingsCommand(patch: Partial<LevelSettingsV3>): EditorCommandLike;
  compositeCommand(label: string, commands: readonly EditorCommandLike[]): EditorCommandLike;
}

/** Everything the content tools need from the rest of the editor and from `@toyart/world`. */
export interface ContentTools extends DocumentTools, PrefabTools, CommandFactories {}

let installed: ContentTools | null = null;

/** Installs the tools; the editor calls it once before mounting the content panels. */
export function installContentTools(tools: ContentTools): void {
  installed = tools;
}

/** The installed tools; throws when the editor has not installed them yet (a wiring bug). */
export function contentTools(): ContentTools {
  if (installed === null) {
    throw new Error(
      "The editor's content tools are not installed: call installContentTools() before mounting the content panels.",
    );
  }
  return installed;
}
