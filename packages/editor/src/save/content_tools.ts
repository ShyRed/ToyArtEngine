/**
 * The command factories and document functions the content tools build on, gathered in one
 * object so every flow takes them as a parameter (tests pass fakes or the real functions).
 *
 * They come from other parts of M08: the Editor Command factories of `src/commands/` (§5) and the
 * `@toyart/world` additions for diffs, merges, Stable IDs and Prefabs (§5.1, §11, §12.3). Panels
 * read them with {@link contentTools}: the real ones ({@link EDITOR_CONTENT_TOOLS}) unless a test
 * installed others with {@link installContentTools}.
 *
 * @module
 */

import type { DocumentEnvelope } from "@toyart/assets";
import type { World } from "@toyart/core";
import {
  allocateStableId,
  applyOverridesToPrefab,
  diffDocuments,
  type DocumentChange,
  type EntityDocument,
  instanceOverrides,
  type LevelSettings,
  mergeDocuments,
  type MergeResult,
  type PrefabDocument,
  prefabDocumentFromWorld,
} from "@toyart/world";
import { compositeCommand } from "../commands/command.ts";
import { setLevelSettingsCommand } from "../commands/document_commands.ts";
import {
  despawnEntitiesCommand,
  reparentCommand,
  spawnEntitiesCommand,
} from "../commands/entity_commands.ts";
import { setComponentCommand, setFieldCommand } from "../commands/field_commands.ts";
import type { EditorCommandLike } from "./seams.ts";

export type { DocumentChange, MergeConflict, MergeResult } from "@toyart/world";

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
  setLevelSettingsCommand(patch: Partial<LevelSettings>): EditorCommandLike;
  compositeCommand(label: string, commands: readonly EditorCommandLike[]): EditorCommandLike;
}

/** Everything the content tools need from the rest of the editor and from `@toyart/world`. */
export interface ContentTools extends DocumentTools, PrefabTools, CommandFactories {}

/** The real tools: the editor's command factories and the `@toyart/world` functions. */
export const EDITOR_CONTENT_TOOLS: ContentTools = {
  diffDocuments,
  mergeDocuments,
  allocateStableId,
  prefabDocumentFromWorld,
  instanceOverrides,
  applyOverridesToPrefab,
  setFieldCommand,
  setComponentCommand,
  spawnEntitiesCommand,
  despawnEntitiesCommand,
  reparentCommand,
  setLevelSettingsCommand,
  compositeCommand,
};

let installed: ContentTools = EDITOR_CONTENT_TOOLS;

/** Replaces the tools (tests pass fakes); the editor itself uses {@link EDITOR_CONTENT_TOOLS}. */
export function installContentTools(tools: ContentTools): void {
  installed = tools;
}

/** The tools the content panels use. */
export function contentTools(): ContentTools {
  return installed;
}
