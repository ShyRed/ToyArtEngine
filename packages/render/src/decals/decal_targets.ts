/**
 * The surfaces a decal conforms to (M16 contract §16, REN-16): static and terrain meshes of the
 * scene that its box overlaps.
 *
 * - Terrain and Static Batches: top-level meshes named `generated:static:…` (Critical terrain
 *   dressing and baked Recipe content, M11/M12).
 * - Entity meshes and glTF models (top-level objects with `userData.entityId`): only when the
 *   Entity is static: no `rigidBody` or a `fixed` one, no Character Controller, and not a decal.
 * - Never: instanced or skinned meshes, the sky, water, particles, hulls, blob shadows, decals.
 *
 * A candidate's geometry bounds (in render space, after `updateMatrixWorld`) must overlap the
 * sphere around the decal box. Runs once per decal build (it allocates); never per Frame.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type { DecalAttribute, DecalProjector, DecalSource } from "./decal_geometry.ts";

/** The members of a three.js object the search reads. */
export interface DecalTargetObject {
  readonly name: string;
  readonly children: readonly DecalTargetObject[];
  readonly userData: Record<string, unknown>;
  readonly matrixWorld: { readonly elements: ArrayLike<number> };
  readonly visible: boolean;
  readonly isMesh?: boolean;
  readonly isInstancedMesh?: boolean;
  readonly isSkinnedMesh?: boolean;
  readonly geometry?: DecalTargetGeometry;
  updateMatrixWorld(force?: boolean): void;
}

/** The members of a three.js geometry the search reads. */
export interface DecalTargetGeometry {
  boundingBox: {
    readonly min: { readonly x: number; readonly y: number; readonly z: number };
    readonly max: { readonly x: number; readonly y: number; readonly z: number };
  } | null;
  readonly index: { readonly count: number; getX(index: number): number } | null;
  computeBoundingBox(): void;
  getAttribute(name: "position" | "normal"): DecalAttribute | undefined;
}

/** Name prefix of terrain and Static Batch meshes (`generated/static_chunks.ts`). */
export const STATIC_GENERATED_PREFIX = "generated:static:";

/** The Component fields the static test reads (loosely typed: render does not import physics). */
interface StaticTestData {
  readonly rigidBody?: { readonly kind?: string };
  readonly characterController?: unknown;
  readonly decal?: unknown;
}

/** True when the Entity's drawn object may receive decals (see the module doc). */
export function isStaticEntity(world: World, id: EntityId): boolean {
  const entity = world.get(id) as StaticTestData | undefined;
  if (entity === undefined || entity.decal !== undefined) return false;
  if (entity.characterController !== undefined) return false;
  const kind = entity.rigidBody?.kind;
  return kind === undefined || kind === "fixed";
}

/** Every static or terrain mesh of `scene` whose bounds overlap the decal box. */
export function collectDecalSources(
  scene: { readonly children: readonly DecalTargetObject[] },
  world: World,
  projector: DecalProjector,
): DecalSource[] {
  const sources: DecalSource[] = [];
  const radius = Math.hypot(projector.size.x, projector.size.y, projector.size.z) / 2;
  for (const object of scene.children) {
    if (!object.visible) continue;
    const entityId = object.userData.entityId;
    const generated = object.name.startsWith(STATIC_GENERATED_PREFIX);
    if (!generated && typeof entityId !== "number") continue;
    if (!generated && !isStaticEntity(world, entityId as EntityId)) continue;
    object.updateMatrixWorld(true);
    addMeshes(object, projector, radius, sources);
  }
  return sources;
}

/** Adds `object` and its descendants that are plain meshes overlapping the decal's sphere. */
function addMeshes(
  object: DecalTargetObject,
  projector: DecalProjector,
  radius: number,
  sources: DecalSource[],
): void {
  if (!object.visible) return;
  const geometry = object.geometry;
  if (
    object.isMesh === true && object.isInstancedMesh !== true && object.isSkinnedMesh !== true &&
    geometry !== undefined
  ) {
    const position = geometry.getAttribute("position");
    if (position !== undefined && overlaps(object, geometry, projector, radius)) {
      sources.push({
        position,
        normal: geometry.getAttribute("normal") ?? null,
        index: geometry.index,
        matrix: object.matrixWorld.elements,
      });
    }
  }
  for (const child of object.children) addMeshes(child, projector, radius, sources);
}

/** True when the render-space bounds of the geometry overlap the sphere around the box. */
function overlaps(
  object: DecalTargetObject,
  geometry: DecalTargetGeometry,
  projector: DecalProjector,
  radius: number,
): boolean {
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box === null) return false;
  const m = object.matrixWorld.elements;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let corner = 0; corner < 8; corner++) {
    const x = (corner & 1) === 0 ? box.min.x : box.max.x;
    const y = (corner & 2) === 0 ? box.min.y : box.max.y;
    const z = (corner & 4) === 0 ? box.min.z : box.max.z;
    const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
    minX = Math.min(minX, wx), maxX = Math.max(maxX, wx);
    minY = Math.min(minY, wy), maxY = Math.max(maxY, wy);
    minZ = Math.min(minZ, wz), maxZ = Math.max(maxZ, wz);
  }
  const c = projector.center;
  const dx = Math.max(minX - c.x, 0, c.x - maxX);
  const dy = Math.max(minY - c.y, 0, c.y - maxY);
  const dz = Math.max(minZ - c.z, 0, c.z - maxZ);
  return dx * dx + dy * dy + dz * dz <= radius * radius;
}
