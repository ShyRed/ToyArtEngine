/**
 * Builds the generated parts of a Recipe or Toy Figure thumbnail (M22 §10) as derived three.js
 * objects: each distinct mesh is acquired once from a {@link GeneratedMeshCache} (colored with the
 * current palette at once, since a thumbnail is captured in one Frame), one draw geometry per mesh
 * part, and one three.js mesh per instance sharing it, with the family's non-instanced generated
 * material. The release gives everything back.
 *
 * @module
 */

import type { GeneratedMaterialSource } from "../backend/materials/toy_materials.ts";
import type { GeneratedMeshCache, MeshEntry } from "../backend/generated/generated_mesh_cache.ts";
import { disposeDrawGeometry, drawGeometry } from "../backend/generated/generated_geometry.ts";
import type { Material, Object3D, ThreeModule } from "../backend/three_types.ts";
import type { GeneratedThumbnailPart } from "./thumbnail_generated.ts";

/** What generated thumbnail parts are built with. */
export interface GeneratedThumbnailContext {
  readonly three: ThreeModule;
  readonly meshes: GeneratedMeshCache;
  readonly materials: GeneratedMaterialSource;
}

/** Unique cache-key prefix per build, so a thumbnail never shares a live owner's entry. */
let nextBuild = 0;

/** Adds every part to `group`; returns the release. */
export function addGeneratedParts(
  ctx: GeneratedThumbnailContext,
  group: Object3D,
  parts: readonly GeneratedThumbnailPart[],
): () => void {
  const build = nextBuild++;
  const entries: MeshEntry[] = [];
  const draws = new Map<string, { geometry: unknown; material: Material }[]>();
  const objects: Object3D[] = [];
  const release = () => {
    for (const object of objects) object.removeFromParent();
    for (const list of draws.values()) {
      for (const draw of list) {
        disposeDrawGeometry(draw.geometry as Parameters<typeof disposeDrawGeometry>[0], true);
        ctx.materials.release(draw.material);
      }
    }
    for (const entry of entries) ctx.meshes.release(entry);
  };
  try {
    for (const part of parts) {
      let list = draws.get(part.meshKey);
      if (list === undefined) {
        const entry = ctx.meshes.acquire(`thumbnail:${build}/${part.meshKey}`, part.mesh);
        entries.push(entry);
        ctx.meshes.advanceColors(entry, Number.MAX_SAFE_INTEGER);
        list = entry.parts.map((shared) => ({
          geometry: drawGeometry(ctx.three, shared),
          material: ctx.materials.acquire(shared.family, false, shared.part.bake ?? null),
        }));
        draws.set(part.meshKey, list);
      }
      for (const draw of list) {
        const object = new ctx.three.Mesh(draw.geometry as never, draw.material) as Object3D;
        object.position.x = part.position.x;
        object.position.y = part.position.y;
        object.position.z = part.position.z;
        object.quaternion.set(part.rotation.x, part.rotation.y, part.rotation.z, part.rotation.w);
        object.scale.set(part.scale.x, part.scale.y, part.scale.z);
        group.add(object);
        objects.push(object);
      }
    }
  } catch (error) {
    release();
    throw error;
  }
  return release;
}
