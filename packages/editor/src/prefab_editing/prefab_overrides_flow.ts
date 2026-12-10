/**
 * Apply and revert Prefab instance overrides (EDT-08, M08 §11).
 *
 * - Apply (per instance or per field) writes the Prefab document with the instance's overrides
 *   (`applyOverridesToPrefab`); the Prefab save is not undoable. The instance then matches its
 *   Prefab again.
 * - Revert per instance respawns the instance from its Prefab at the same placement (one command,
 *   undoable). Revert per field sets the field back to the Prefab's value.
 *
 * @module
 */

import { formatDocument } from "@toyart/assets";
import type { World } from "@toyart/core";
import type { EntityDocument, PrefabDocument } from "@toyart/world";
import { commandLabels } from "../commands/command_labels.ts";
import type { CommandFactories, PrefabTools } from "../save/content_tools.ts";
import type { EditorCommandLike, ProjectDocumentsClient } from "../save/seams.ts";
import { pathSegments } from "../save/conflict.ts";
import { liveEntity, prefabDisplayName } from "./create_prefab.ts";

/** The note the confirmation shows before a Prefab is written by Apply. */
export const APPLY_IS_NOT_UNDOABLE =
  "Applying writes the Prefab document; undo does not revert the Prefab.";

/** How an apply ended. */
export type ApplyOutcome =
  | { readonly ok: true; readonly prefabId: string; readonly revision: string }
  | { readonly ok: false; readonly code: string; readonly message: string };

/** The Prefab Asset ID of an instance root, or undefined when `uid` is not one. */
export function prefabOfInstance(world: World, uid: string): string | undefined {
  const provenance = liveEntity(world, uid)?.prefabInstance;
  return provenance !== undefined && provenance.path === "" && !provenance.unresolved
    ? provenance.prefab
    : undefined;
}

/**
 * Only the overrides at `component`/`path` of the Entity `childPath` ("" = the root): the patch a
 * per-field apply writes. Returns an empty patch when there is none.
 */
export function overridesAt(
  overrides: EntityDocument,
  childPath: string,
  component: string,
  path: string,
): EntityDocument {
  const source = childPath === ""
    ? overrides as Record<string, unknown>
    : (overrides.$overrides?.[childPath] ?? {}) as Record<string, unknown>;
  const value = valueAt(source[component], pathSegments(path));
  if (value === undefined) return { id: overrides.id } as EntityDocument;
  const patch = nest(pathSegments(path), value);
  const data = { [component]: patch };
  return (childPath === ""
    ? { id: overrides.id, ...data }
    : { id: overrides.id, $overrides: { [childPath]: data } }) as EntityDocument;
}

/** Writes the instance's overrides (all, or `only` a per-field patch) into its Prefab document. */
export async function applyOverrides(input: {
  readonly world: World;
  readonly instanceUid: string;
  readonly tools: PrefabTools;
  readonly documents: ProjectDocumentsClient;
  /** A per-field patch from {@link overridesAt}; default: every override except placement. */
  readonly only?: EntityDocument;
}): Promise<ApplyOutcome> {
  const prefabId = prefabOfInstance(input.world, input.instanceUid);
  if (prefabId === undefined) return failed(`${input.instanceUid} is not a Prefab instance.`);
  try {
    const stored = await input.documents.get(prefabId);
    if (stored === null) return failed(`${prefabId} is not a Project document.`);
    const overrides = input.only ??
      withoutPlacement(input.tools.instanceOverrides(input.world, input.instanceUid));
    const prefab = JSON.parse(stored.text) as PrefabDocument;
    const applied = input.tools.applyOverridesToPrefab(prefab, overrides);
    const result = await input.documents.put(prefabId, formatDocument(applied), stored.revision);
    if (!result.ok) {
      return { ok: false, code: "TAE9602", message: `TAE9602 ${prefabId} changed on the server.` };
    }
    return { ok: true, prefabId, revision: result.revision };
  } catch (cause) {
    return failed(cause instanceof Error ? cause.message : String(cause));
  }
}

/** The instance patch without its placement (`transform` stays on the instance). */
export function withoutPlacement(overrides: EntityDocument): EntityDocument {
  const { transform: _placement, ...rest } = overrides as Record<string, unknown>;
  return rest as EntityDocument;
}

/**
 * Reverts every override of an instance: despawn it and spawn its Prefab again with the same
 * Stable ID and placement. Undo restores the overridden instance.
 */
export function revertInstanceCommand(
  world: World,
  instanceUid: string,
  tools: Pick<
    CommandFactories,
    "compositeCommand" | "despawnEntitiesCommand" | "spawnEntitiesCommand"
  >,
): EditorCommandLike | null {
  const prefabId = prefabOfInstance(world, instanceUid);
  const transform = liveEntity(world, instanceUid)?.transform;
  if (prefabId === undefined || transform === undefined) return null;
  const entry = { id: instanceUid, $prefab: prefabId, transform } as unknown as EntityDocument;
  return tools.compositeCommand(commandLabels.revertPrefab(prefabDisplayName(prefabId)), [
    tools.despawnEntitiesCommand([instanceUid]),
    tools.spawnEntitiesCommand([entry], commandLabels.spawn(1)),
  ]);
}

/**
 * The authored value of `component`/`path` on the Prefab entry `entryId` ("root" for the root),
 * following Prefab Variant bases (each variant's patch entry merged over its base's). Undefined
 * when the Prefab does not author it (the field's default applies).
 */
export async function prefabFieldValue(
  documents: ProjectDocumentsClient,
  prefabId: string,
  entryId: string,
  component: string,
  path: string,
): Promise<unknown> {
  const chain: PrefabDocument[] = [];
  for (let id: string | undefined = prefabId; id !== undefined && chain.length < 16;) {
    const stored = await documents.get(id);
    if (stored === null) break;
    const document = JSON.parse(stored.text) as PrefabDocument;
    chain.unshift(document);
    id = document.base;
  }
  let value: unknown = undefined;
  for (const document of chain) {
    const entry = document.entities.find((candidate) => candidate.id === entryId) as
      | Record<string, unknown>
      | undefined;
    const layer = valueAt(entry?.[component], pathSegments(path));
    if (layer !== undefined) value = layer;
  }
  return value;
}

/** Revert one field: set it to the Prefab's value (null when the Prefab leaves it at default). */
export async function revertFieldCommand(input: {
  readonly world: World;
  readonly instanceUid: string;
  /** The Entity's child path inside the instance ("" = root). */
  readonly childPath: string;
  readonly component: string;
  readonly path: string;
  readonly documents: ProjectDocumentsClient;
  readonly tools: Pick<CommandFactories, "setFieldCommand">;
}): Promise<EditorCommandLike | null> {
  const prefabId = prefabOfInstance(input.world, input.instanceUid);
  if (prefabId === undefined) return null;
  const entryId = input.childPath === "" ? "root" : input.childPath.split("/").at(-1)!;
  const value = await prefabFieldValue(
    input.documents,
    prefabId,
    entryId,
    input.component,
    input.path,
  );
  if (value === undefined) return null;
  const uid = input.childPath === ""
    ? input.instanceUid
    : `${input.instanceUid}/${input.childPath}`;
  return input.tools.setFieldCommand(uid, input.component, input.path, value);
}

function failed(reason: string): ApplyOutcome {
  return { ok: false, code: "TAE9603", message: `TAE9603 Save failed: ${reason}` };
}

/** The value at `segments` below `value`, or undefined. */
function valueAt(value: unknown, segments: readonly (string | number)[]): unknown {
  let current = value;
  for (const segment of segments) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string | number, unknown>)[segment];
  }
  return current;
}

/** `{ a: { b: value } }` for segments ["a", "b"] (lists are not nested into: whole values). */
function nest(segments: readonly (string | number)[], value: unknown): unknown {
  return segments.reduceRight<unknown>((inner, key) => ({ [key]: inner }), value);
}
