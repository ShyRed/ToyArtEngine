/**
 * Kit Grid colliders (M11 contract §12.4): for each Entity with `transform` and `kitGrid`, the
 * engine keeps runtime child Entities with `rigidBody { kind: "fixed" }` and a box `collider`
 * (boxes from `kit_grid_boxes.ts`). They carry no `uid`, so Level saves never write them. They
 * have no `parent` Component (physics builds no body for an Entity with one, TAE6104): the System
 * places them in World space itself and despawns them with their Kit Grid Entity.
 *
 * The System runs last in `postRender`, so the colliders follow cell edits in Edit Mode (paused, no
 * Ticks) and in Play; physics creates their bodies on the next Tick. A grid is rebuilt only when
 * its transform, kit, plane, sizes, seed, cells or the Recipe library change. A missing or non-`kitPiece`
 * Kit Set logs TAE7905 / TAE7913 once per change and leaves the grid without colliders.
 *
 * Physics Components only; the physics package is unchanged.
 *
 * @module
 */

import {
  type AnySystemDefinition,
  type ComponentTypes,
  defineSystem,
  type Entity,
  type EntityId,
  type EntityWith,
  isToyArtError,
  type Logger,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import { KIT_GRID_COLLIDER_NAME, procgenErrors, recipesOf, resolveRecipe } from "@toyart/procgen";
import { type KitColliderBox, kitGridBoxes, type KitSetShape } from "./kit_grid_boxes.ts";

/** `name.value` of every collider Entity, for the hierarchy, automation and render's avoid shapes. */
export { KIT_GRID_COLLIDER_NAME };

/** The colliders the System keeps for one Kit Grid Entity. */
interface GridColliders {
  /** The Kit Grid Entity (a despawned and reused id is a different object). */
  readonly grid: Entity;
  /** What the children were built from. */
  readonly signature: string;
  readonly children: Entity[];
}

type KitGridData = ComponentTypes["kitGrid"];
type TransformData = ComponentTypes["transform"];

const SYSTEM_DOC =
  "Keeps runtime fixed box colliders (Entities without a uid, never saved) for the cells of every kitGrid Entity.";

/** Creates `engine.kitColliders` (the Kit Grid colliders System) for one Game. */
export function createKitGridCollidersSystem(): AnySystemDefinition {
  const kept = new Map<EntityId, GridColliders>();
  return defineSystem({
    // Last in the Frame: no other System's schedule position moves, and it runs while paused.
    phase: "postRender",
    after: ["engine.settingsSave"],
    queries: { grids: { with: ["transform", "kitGrid"] } },
    doc: SYSTEM_DOC,
    run(world, { queries, log }) {
      const grids = queries.grids.entities;
      if (grids.length === 0 && kept.size === 0) return;
      syncKitGridColliders(world, grids, kept, log);
    },
  });
}

/** Rebuilds the colliders of changed grids and forgets grids that are gone. */
export function syncKitGridColliders(
  world: World,
  grids: readonly EntityWith<"transform" | "kitGrid">[],
  kept: Map<EntityId, GridColliders>,
  log: Logger,
): void {
  for (const [id, entry] of kept) {
    if (world.get(id) === entry.grid && entry.grid.kitGrid !== undefined) continue;
    despawnAll(world, entry.children);
    kept.delete(id);
  }
  if (grids.length === 0) return;
  const revision = recipesOf(world).revision;
  for (const grid of grids) {
    const signature = gridSignature(grid.transform, grid.kitGrid, revision);
    const entry = kept.get(grid.id);
    if (entry !== undefined && entry.grid === grid && entry.signature === signature) continue;
    if (entry !== undefined) despawnAll(world, entry.children);
    const boxes = boxesOf(world, grid, log);
    kept.set(grid.id, {
      grid,
      signature,
      children: boxes.map((box) => spawnCollider(world, grid, box)),
    });
  }
}

/** Everything the boxes depend on, as one string. */
function gridSignature(transform: TransformData, kitGrid: KitGridData, revision: number): string {
  const { position: p, rotation: r, scale: s } = transform;
  const pose = [p.x, p.y, p.z, r.x, r.y, r.z, r.w, s.x, s.y, s.z].join(",");
  const cells = kitGrid.cells.map((c) => `${c.x},${c.y},${c.z},${c.piece},${c.rotation}`);
  const { kit, plane, cellSize, layerHeight, seed } = kitGrid;
  return `${revision}|${pose}|${kit}|${plane}|${cellSize}|${layerHeight}|${seed}|${
    cells.join(";")
  }`;
}

/** The boxes of one grid, or none (logged) when its Kit Set cannot be resolved. */
function boxesOf(
  world: World,
  grid: Entity & { kitGrid: KitGridData },
  log: Logger,
): KitColliderBox[] {
  const { kitGrid } = grid;
  if (kitGrid.kit === "" || kitGrid.cells.length === 0) return [];
  try {
    return kitGridBoxes(kitGrid, kitSetShape(world, grid.id, kitGrid));
  } catch (error) {
    if (!isToyArtError(error)) throw error;
    log.warn(error);
    return [];
  }
}

/** The resolved `kitPiece` params the boxes need; TAE7905 unknown, TAE7913 not a Kit Set. */
export function kitSetShape(world: World, entity: EntityId, kitGrid: KitGridData): KitSetShape {
  const library = recipesOf(world);
  const document = library.get(kitGrid.kit);
  if (document.generator !== "kitPiece") {
    throw procgenErrors.invalidKitGrid({
      entity: `Entity ${entity}`,
      reason: `"${kitGrid.kit}" is not a kitPiece Kit Set`,
    });
  }
  const { params } = resolveRecipe(library, world.resource("generators"), kitGrid.kit, {
    seed: kitGrid.seed,
  });
  return {
    tiling: params.tiling as KitSetShape["tiling"],
    piece: params.piece as KitSetShape["piece"],
    height: params.height as number,
    thickness: params.thickness as number,
  };
}

/**
 * One runtime child: fixed body and box collider placed by the grid's transform. The box keeps the
 * grid's rotation; the grid's scale goes into the box size (boxes are axis-aligned in the grid's
 * frame), so the child's own scale stays 1.
 */
function spawnCollider(
  world: World,
  grid: Entity & { transform: TransformData },
  box: KitColliderBox,
): Entity {
  const parent = grid.transform;
  const size = {
    x: box.size.x * Math.abs(parent.scale.x),
    y: box.size.y * Math.abs(parent.scale.y),
    z: box.size.z * Math.abs(parent.scale.z),
  };
  return world.spawn({
    transform: { position: worldPosition(parent, box.center), rotation: { ...parent.rotation } },
    rigidBody: { kind: "fixed" },
    collider: { shape: { kind: "box", size } },
    name: { value: KIT_GRID_COLLIDER_NAME },
  });
}

/** The parent's transform applied to a local point (as core.hierarchy does). */
function worldPosition(parent: TransformData, local: Vec3): Vec3 {
  const scaled = vec3.create(
    parent.scale.x * local.x,
    parent.scale.y * local.y,
    parent.scale.z * local.z,
  );
  vec3.applyQuat(scaled, scaled, parent.rotation);
  return vec3.add(scaled, parent.position, scaled);
}

function despawnAll(world: World, children: readonly Entity[]): void {
  for (const child of children) world.despawn(child);
}
