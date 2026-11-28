/**
 * What a model slot can draw, from its handles (AST-13, M04 §10.6, §12.1): pure reads.
 *
 * - `loading`: the mesh (or `model.texture`) handle is still loading;
 * - `ready`: the mesh handle holds a value of the `mesh` loader;
 * - `missing` with a cause: no Asset registry, an unknown ID, a failed handle, an Asset of another
 *   type, or a value without a mesh loader (a Game whose renderer registered no loaders).
 *
 * @module
 */

import type { AssetManifestEntry, AssetRegistry, MeshMeta } from "@toyart/assets";
import { isLoadedModelAsset } from "../assets/model_asset.ts";
import type { Texture } from "../three_types.ts";
import type { ModelBounds } from "./bind_position.ts";
import type { ModelTexture } from "./model_instance.ts";
import type { ModelSlot } from "./model_slot.ts";

/** The drawable state of a slot. */
export type ModelAssetState = "loading" | "ready" | "missing";

/** The handles a state is read from. */
type SlotHandles = Pick<ModelSlot, "assetId" | "handle" | "textureHandle">;

/** The state of `slot`'s handles (see the module doc). Allocation-free (runs every Frame). */
export function modelAssetState(assets: AssetRegistry | null, slot: SlotHandles): ModelAssetState {
  if (assets === null) return "missing";
  const entry = assets.entry(slot.assetId);
  const handle = slot.handle;
  if (entry !== undefined && entry.type !== "mesh" || handle === null) return "missing";
  if (handle.status === "loading") return "loading";
  if (handle.status !== "ready" || !isLoadedModelAsset(handle.value)) return "missing";
  return slot.textureHandle?.status === "loading" ? "loading" : "ready";
}

/** Why a slot is `missing`, in words for TAE7004 (`Asset "<id>" is <cause>`). */
export function missingCause(assets: AssetRegistry | null, slot: SlotHandles): string {
  if (assets === null) return "unavailable: the Game has no Asset registry";
  const entry = assets.entry(slot.assetId);
  if (entry !== undefined && entry.type !== "mesh") return `a ${entry.type} Asset, not a mesh`;
  const handle = slot.handle;
  if (entry === undefined && handle?.status !== "ready") return "not in the Asset Manifest";
  if (handle === null) return "not acquired";
  if (handle.status !== "ready") {
    return `failed to load (${handle.error?.what ?? handle.status})`;
  }
  return "loaded without a mesh loader (the renderer registered no Asset loaders)";
}

/** The manifest bounds of a mesh entry, if it has them. */
export function modelBoundsOf(entry: AssetManifestEntry | undefined): ModelBounds | undefined {
  if (entry === undefined || entry.type !== "mesh") return undefined;
  return (entry.meta as Partial<MeshMeta> | undefined)?.bounds;
}

/** The loaded `model.texture` of a slot, or null (none, loading or failed: drawn without it). */
export function modelTextureOf(
  slot: Pick<ModelSlot, "textureId" | "textureHandle">,
): ModelTexture | null {
  const handle = slot.textureHandle;
  if (slot.textureId === null || handle === null || handle.status !== "ready") return null;
  const value = handle.value as Texture | undefined;
  if (value === undefined || typeof (value as { dispose?: unknown }).dispose !== "function") {
    return null;
  }
  return { id: slot.textureId, texture: value };
}
