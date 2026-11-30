/**
 * Editing a Prefab in isolation and Prefab Variants (EDT-08, M08 §11).
 *
 * Isolation opens the Prefab as a temporary Edit State: a Level document with the Prefab's
 * entries as plain Entities (its root renamed to a Level entry id), using the open Level's
 * Perspective and Style. Save writes `prefabDocumentFromWorld`; Close restores the Level's Edit
 * State from the dump taken when isolation opened. A Prefab Variant is opened as one instance of
 * itself, so its save writes only patches.
 *
 * @module
 */

import { formatDocument } from "@toyart/assets";
import type { World } from "@toyart/core";
import {
  dumpWorld,
  type EntityDocument,
  type LevelDocument,
  type PrefabDocument,
  type WorldDumpDocument,
} from "@toyart/world";
import type { PrefabTools } from "../save/content_tools.ts";
import { restoreDump } from "../save/restore_dump.ts";
import type { EditorHostLike, ProjectDocumentsClient, PutResult } from "../save/seams.ts";
import { PREFAB_ID_PREFIX, prefabNameProblem } from "./create_prefab.ts";

/** The Stable ID of the isolated Prefab's root in the temporary Edit State. */
export function isolationRootId(prefabId: string): string {
  return prefabId.slice(PREFAB_ID_PREFIX.length).slice(0, 40).replace(/-+$/, "");
}

/** Rewrites Prefab-internal references ("root", "/x") to Level entry ids. */
function rewriteRefs(value: unknown, rootId: string, ids: ReadonlySet<string>): unknown {
  if (typeof value === "string") {
    if (value === "root" || value === "/root") return rootId;
    if (value.startsWith("/") && ids.has(value.slice(1))) return value.slice(1);
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => rewriteRefs(item, rootId, ids));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, rewriteRefs(item, rootId, ids)]),
    );
  }
  return value;
}

/**
 * The temporary Level document of an isolated Prefab. Non-variants: the entries as plain
 * Entities. Variants: one instance entry of the variant.
 */
export function isolationLevel(prefab: PrefabDocument, level: LevelDocument | null): LevelDocument {
  const rootId = isolationRootId(prefab.id);
  const ids = new Set(prefab.entities.map((entry) => entry.id));
  const entities: EntityDocument[] = prefab.base !== undefined
    ? [{ id: rootId, $prefab: prefab.id } as EntityDocument]
    : prefab.entities.map((entry) => {
      const rewritten = rewriteRefs(entry, rootId, ids) as Record<string, unknown>;
      return { ...rewritten, id: entry.id === "root" ? rootId : entry.id } as EntityDocument;
    });
  const settings = level?.settings === undefined ? {} : {
    settings: {
      ...(level.settings.perspective === undefined
        ? {}
        : { perspective: level.settings.perspective }),
      ...(level.settings.style === undefined ? {} : { style: level.settings.style }),
    },
  };
  return {
    type: "level",
    formatVersion: 2,
    id: `level.${rootId}`,
    name: "prefabIsolation",
    componentVersions: prefab.componentVersions,
    ...settings,
    entities,
  } as LevelDocument;
}

/** An open isolation: what Save writes and what Close restores. */
export interface PrefabIsolation {
  readonly prefabId: string;
  /** The revision Save checks against. */
  revision: string;
  readonly prefab: PrefabDocument;
  /** The isolated root's Stable ID. */
  readonly rootUid: string;
  /** The Level's Edit State when isolation opened. */
  readonly levelDump: WorldDumpDocument;
}

/** Opens `prefabId` in isolation: dumps the Level's Edit State, then loads the Prefab. */
export async function openPrefabIsolation(input: {
  readonly host: Pick<EditorHostLike, "world" | "loadEditState">;
  readonly documents: ProjectDocumentsClient;
  readonly prefabId: string;
  readonly level: LevelDocument | null;
}): Promise<PrefabIsolation | null> {
  const stored = await input.documents.get(input.prefabId);
  if (stored === null) return null;
  const prefab = JSON.parse(stored.text) as PrefabDocument;
  const levelDump = dumpWorld(input.host.world, { purpose: "dump" });
  input.host.loadEditState(isolationLevel(prefab, input.level));
  return {
    prefabId: input.prefabId,
    revision: stored.revision,
    prefab,
    rootUid: isolationRootId(input.prefabId),
    levelDump,
  };
}

/** Saves the isolated Prefab (revision-checked); updates the isolation's revision on success. */
export async function savePrefabIsolation(
  isolation: PrefabIsolation,
  world: World,
  tools: Pick<PrefabTools, "prefabDocumentFromWorld">,
  documents: ProjectDocumentsClient,
): Promise<PutResult> {
  const document = tools.prefabDocumentFromWorld(world, isolation.rootUid, {
    base: isolation.prefab,
  });
  const result = await documents.put(
    isolation.prefabId,
    formatDocument(document),
    isolation.revision,
  );
  if (result.ok) isolation.revision = result.revision;
  return result;
}

/** Closes isolation: the Level's Edit State comes back exactly as it was. */
export function closePrefabIsolation(isolation: PrefabIsolation, world: World): void {
  restoreDump(world, isolation.levelDump);
}

/** A Prefab Variant document of `baseId` named `prefab.<name>`: no entries yet. */
export function variantDocument(baseId: string, name: string): PrefabDocument {
  const problem = prefabNameProblem(name);
  if (problem !== null) throw new RangeError(`Invalid Prefab name "${name}": ${problem}`);
  return {
    type: "prefab",
    formatVersion: 1,
    id: PREFAB_ID_PREFIX + name,
    base: baseId,
    componentVersions: {},
    entities: [],
  };
}

/** "Create variant" in the asset browser: writes the variant (create; fails when it exists). */
export async function createVariant(
  documents: ProjectDocumentsClient,
  baseId: string,
  name: string,
): Promise<PutResult> {
  const document = variantDocument(baseId, name);
  return await documents.put(document.id, formatDocument(document), null);
}
