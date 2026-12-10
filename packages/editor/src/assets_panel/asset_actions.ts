/**
 * What the asset browser does with an Asset (EDT-07, M08 §14.1): drag it into the viewport (one
 * spawn command), find its usages, upload dropped files and register them at once.
 *
 * @module
 */

import { commandLabels } from "../commands/command_labels.ts";
import type { AssetManifestDocument, AssetSource, AssetType } from "@toyart/assets";
import type { RegistryView, Vec3, World } from "@toyart/core";
import type { EntityDocument } from "@toyart/world";
import { findReferences } from "../problems/field_walk.ts";
import type { CommandFactories, PrefabTools } from "../save/content_tools.ts";
import type { EditorCommandLike, ProjectAssetsClient, UploadedAssetInfo } from "../save/seams.ts";

/** The move snap step (m) dropped Assets snap to; equal to the gizmos' MOVE_SNAP_M (§7). */
export const DROP_SNAP_M = 0.25;

/** The code that wraps a rejected upload (catalog: `src/editor_errors.ts`). */
export const UPLOAD_FAILED_CODE = "TAE9608";

/** Asset types that can be dragged into the viewport. */
export function isPlaceable(type: AssetType): boolean {
  return type === "prefab" || type === "mesh";
}

/** `value` snapped to `step` (step 0 leaves it). */
function snapped(value: number, step: number): number {
  return step > 0 ? Math.round(value / step) * step : value;
}

/** The base of a dropped Asset's Stable ID: its name without the type prefix. */
export function stableIdBaseOf(assetId: string): string {
  return assetId.slice(assetId.indexOf(".") + 1);
}

/**
 * The entry a drop spawns: a Prefab instance, or for a mesh Asset an Entity drawing it with
 * `model` (the Component that draws mesh Assets). Position snapped on every axis.
 */
export function droppedEntry(
  uid: string,
  assetId: string,
  type: AssetType,
  point: Vec3,
  snapStep: number = DROP_SNAP_M,
): EntityDocument {
  const position = {
    x: snapped(point.x, snapStep),
    y: snapped(point.y, snapStep),
    z: snapped(point.z, snapStep),
  };
  const entry = type === "prefab"
    ? { id: uid, $prefab: assetId, transform: { position } }
    : { id: uid, transform: { position }, model: { asset: assetId } };
  return entry as unknown as EntityDocument;
}

/**
 * The one command a drop runs, with the new Stable ID; null for Asset types that cannot be placed.
 * `place` lets the side-scroller layer tools move the entry onto the active layer.
 */
export function dropAssetCommand(input: {
  readonly world: World;
  readonly assetId: string;
  readonly type: AssetType;
  readonly point: Vec3;
  readonly tools:
    & Pick<PrefabTools, "allocateStableId">
    & Pick<CommandFactories, "spawnEntitiesCommand">;
  readonly reserved?: ReadonlySet<string>;
  readonly place?: (entry: EntityDocument) => EntityDocument;
}): { readonly uid: string; readonly command: EditorCommandLike } | null {
  if (!isPlaceable(input.type)) return null;
  const uid = input.tools.allocateStableId(
    input.world,
    stableIdBaseOf(input.assetId),
    input.reserved,
  );
  const entry = droppedEntry(uid, input.assetId, input.type, input.point);
  const placed = input.place?.(entry) ?? entry;
  return {
    uid,
    command: input.tools.spawnEntitiesCommand([placed], commandLabels.placeAsset(input.assetId)),
  };
}

/** Where an Asset is used: other Assets (manifest) and Entities of the Edit State (Stable IDs). */
export interface AssetUsages {
  readonly assets: readonly string[];
  readonly entities: readonly string[];
}

/** "Find usages": `usages(id)` plus the Entities whose Component data names `id`. */
export function findAssetUsages(
  world: World,
  registry: RegistryView,
  usages: (id: string) => readonly string[],
  assetId: string,
): AssetUsages {
  const entities: string[] = [];
  for (const entity of world.entities) {
    const uid = entity.uid?.value;
    if (uid === undefined) continue;
    const uses = Object.entries(entity).some(([name, data]) => {
      const component = name === "id" ? undefined : registry.component(name);
      return component !== undefined &&
        findReferences(component.fields, data).some((reference) =>
          reference.kind === "assetId" && reference.value === assetId
        );
    });
    if (uses) entities.push(uid);
  }
  return { assets: usages(assetId), entities };
}

/** The result of uploading dropped files. */
export interface UploadReport {
  readonly uploaded: readonly UploadedAssetInfo[];
  /** One TAE9608 message per rejected file. */
  readonly errors: readonly string[];
}

/**
 * Uploads each file, then merges the uploads manifest into the running registry so the new
 * Assets load at once (`mergeManifest`, §14.2). A rejected file does not stop the others.
 */
export async function uploadFiles(input: {
  readonly client: ProjectAssetsClient;
  readonly files: readonly { readonly blob: Blob; readonly name: string }[];
  readonly registry: {
    mergeManifest?(manifest: AssetManifestDocument, source: AssetSource): void;
  };
  readonly source: AssetSource;
}): Promise<UploadReport> {
  const uploaded: UploadedAssetInfo[] = [];
  const errors: string[] = [];
  for (const file of input.files) {
    try {
      uploaded.push(await input.client.upload(file.blob, file.name));
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      errors.push(`${UPLOAD_FAILED_CODE} Upload failed: ${file.name}: ${reason}`);
    }
  }
  if (uploaded.length > 0) {
    try {
      // The server writes manifest format 1; the registry migrates it to 2 (identity, M14 §4.2).
      const manifest = await input.client.manifest() as unknown as AssetManifestDocument;
      input.registry.mergeManifest?.(manifest, input.source);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      errors.push(`${UPLOAD_FAILED_CODE} The uploads manifest could not be loaded: ${reason}`);
    }
  }
  return { uploaded, errors };
}
