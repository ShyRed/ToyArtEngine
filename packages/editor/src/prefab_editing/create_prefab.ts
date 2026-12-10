/**
 * "Create Prefab from selection" (EDT-08, M08 §11): the selected roots become `prefab.<name>`
 * and are replaced by one instance at the same place, as one composite command.
 *
 * One selected root becomes the Prefab's root. Several get a new group root at their centre with
 * them as children. The Prefab document is written first (create, revision null); undoing the
 * command restores the Entities and keeps the saved document.
 *
 * @module
 */

import { formatDocument, isAssetId } from "@toyart/assets";
import type { Entity, EntityId, Vec3, World } from "@toyart/core";
import type { EntityDocument, PrefabDocument } from "@toyart/world";
import { commandLabels } from "../commands/command_labels.ts";
import type { CommandFactories, PrefabTools } from "../save/content_tools.ts";
import type { EditorCommandLike, ProjectDocumentsClient } from "../save/seams.ts";

/** The id prefix of Prefab documents. */
export const PREFAB_ID_PREFIX = "prefab.";

/** The Prefab's name for labels: its Asset ID without {@link PREFAB_ID_PREFIX}. */
export function prefabDisplayName(prefabId: string): string {
  return prefabId.startsWith(PREFAB_ID_PREFIX) ? prefabId.slice(PREFAB_ID_PREFIX.length) : prefabId;
}

/** Why `name` is not a valid Prefab name, or null. */
export function prefabNameProblem(name: string): string | null {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
    return "Use lower-case letters, digits and single hyphens (for example toy-crate).";
  }
  return isAssetId(PREFAB_ID_PREFIX + name) ? null : "The name is too long.";
}

/** The Stable ID of a live Entity's parent, or null. */
function parentUid(world: World, entity: Entity): string | null {
  const parent = entity.parent?.entity;
  if (parent === undefined || parent === null) return null;
  return world.get(parent as EntityId)?.uid?.value ?? null;
}

/** The live Entity with a Stable ID, or undefined. */
export function liveEntity(world: World, uid: string): Entity | undefined {
  const id = world.resource("stableIds").get(uid);
  return id === undefined ? undefined : world.get(id);
}

/** The selected uids that have no selected ancestor, in selection order. */
export function selectionRoots(world: World, uids: readonly string[]): readonly string[] {
  const selected = new Set(uids);
  return uids.filter((uid) => {
    let entity = liveEntity(world, uid);
    while (entity !== undefined) {
      const parent = parentUid(world, entity);
      if (parent === null) return true;
      if (selected.has(parent)) return false;
      entity = liveEntity(world, parent);
    }
    return false; // not alive
  });
}

/** The mean position of the roots' transforms. */
export function centreOf(world: World, uids: readonly string[]): Vec3 {
  const sum = { x: 0, y: 0, z: 0 };
  for (const uid of uids) {
    const position = liveEntity(world, uid)?.transform?.position ?? sum;
    sum.x += position.x;
    sum.y += position.y;
    sum.z += position.z;
  }
  const count = Math.max(uids.length, 1);
  return { x: sum.x / count, y: sum.y / count, z: sum.z / count };
}

/** What creating a Prefab from the selection needs. */
export interface CreatePrefabInput {
  readonly world: World;
  readonly selection: readonly string[];
  /** Kebab case ({@link prefabNameProblem}). */
  readonly name: string;
  readonly tools: PrefabTools & CommandFactories;
  readonly documents: ProjectDocumentsClient;
  /** Ids the working document reserves (its entry ids and retiredIds). */
  readonly reserved?: ReadonlySet<string>;
}

/** How creating a Prefab ended. */
export type CreatePrefabOutcome =
  | {
    readonly ok: true;
    readonly prefabId: string;
    readonly document: PrefabDocument;
    /** Run it on the command stack: replaces the selection by the instance. */
    readonly command: EditorCommandLike;
    readonly instanceUid: string;
  }
  | { readonly ok: false; readonly code: string; readonly message: string };

/**
 * Writes `prefab.<name>` from the selection and returns the command that replaces the selection
 * with one instance. The World is unchanged when this returns (the caller runs the command).
 */
export async function createPrefabFromSelection(
  input: CreatePrefabInput,
): Promise<CreatePrefabOutcome> {
  const { world, tools, name } = input;
  const problem = prefabNameProblem(name);
  if (problem !== null) return { ok: false, code: "TAE9603", message: `TAE9603 ${problem}` };
  const roots = selectionRoots(world, input.selection);
  if (roots.length === 0) {
    return { ok: false, code: "TAE9603", message: "TAE9603 Select at least one Entity." };
  }
  const prefabId = PREFAB_ID_PREFIX + name;
  const reserved = new Set(input.reserved ?? []);
  const position = roots.length === 1
    ? liveEntity(world, roots[0])?.transform?.position ?? { x: 0, y: 0, z: 0 }
    : centreOf(world, roots);

  // Several roots: a group root at their centre holds them while the document is written.
  const grouping: EditorCommandLike[] = [];
  let rootUid = roots[0];
  if (roots.length > 1) {
    rootUid = tools.allocateStableId(world, name, reserved);
    reserved.add(rootUid);
    grouping.push(
      tools.spawnEntitiesCommand([{ id: rootUid, transform: { position } } as EntityDocument]),
      ...roots.map((uid) => tools.reparentCommand(uid, rootUid)),
    );
  }
  const group = tools.compositeCommand(commandLabels.groupSelection(roots.length), grouping);
  let document: PrefabDocument;
  group.do(world);
  try {
    document = tools.prefabDocumentFromWorld(world, rootUid, { base: null, name });
  } finally {
    group.undo(world);
  }

  let written;
  try {
    written = await input.documents.put(prefabId, formatDocument(document), null);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return { ok: false, code: "TAE9603", message: `TAE9603 Save failed: ${prefabId}: ${reason}` };
  }
  if (!written.ok) {
    return { ok: false, code: "TAE9603", message: `TAE9603 ${prefabId} already exists.` };
  }

  const instanceUid = tools.allocateStableId(world, name, reserved);
  const instance = {
    id: instanceUid,
    $prefab: prefabId,
    transform: { position },
  } as EntityDocument;
  const command = tools.compositeCommand(commandLabels.createPrefab(name), [
    tools.despawnEntitiesCommand(roots),
    tools.spawnEntitiesCommand([instance], commandLabels.spawn(1)),
  ]);
  return { ok: true, prefabId, document, command, instanceUid };
}
