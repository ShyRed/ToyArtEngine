/**
 * Kit Grid colliders (M11 contract §12.4): for each Entity with `transform` and `kitGrid`, the
 * engine keeps runtime child Entities with `rigidBody { kind: "fixed" }` and a box `collider`
 * (boxes from `kit_grid_boxes.ts`). They carry no `uid`, so Level saves never write them. They
 * have no `parent` Component (physics builds no body for an Entity with one, TAE6104): the System
 * places them in World space itself and despawns them with their Kit Grid Entity.
 *
 * The System runs last in `postRender`, so the colliders follow cell edits in Edit Mode (paused, no
 * Ticks) and in Play; physics creates their bodies on the next Tick. A grid is rebuilt only when
 * its transform, kit, plane, sizes, seed, cells or the Recipe library change; an unchanged grid
 * is compared field by field without allocating. A missing or non-`kitPiece`
 * Kit Set logs TAE7905 / TAE7913 once per change and leaves the grid without colliders.
 *
 * Physics Components only; the physics package is unchanged. The System itself
 * (`engine.kitColliders`) is in `generation_wiring.ts`; this module loads with the generation code
 * (`generation_glue.ts`), so it is not in a Game's eager chunks.
 *
 * @module
 */

import {
  type ComponentTypes,
  type Entity,
  type EntityId,
  type EntityWith,
  isToyArtError,
  type Logger,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import { KIT_GRID_COLLIDER_NAME, recipesOf } from "@toyart/procgen";
import {
  procgenErrors,
  resolveRecipe,
  sortKitCells,
  validateKitCells,
} from "@toyart/procgen/generators";
import { type KitColliderBox, kitGridBoxes, type KitSetShape } from "./kit_grid_boxes.ts";

/** `name.value` of every collider Entity, for the hierarchy, automation and render's avoid shapes. */
export { KIT_GRID_COLLIDER_NAME };

/** The colliders the System keeps for one Kit Grid Entity. */
export interface GridColliders {
  /** The Kit Grid Entity (a despawned and reused id is a different object). */
  readonly grid: Entity;
  /** What the children were built from (compared exactly, without allocating, every Frame). */
  readonly snapshot: GridSnapshot;
  readonly children: Entity[];
}

/**
 * Everything a grid's boxes depend on, copied when the grid is (re)built. Compared field by field
 * on steady Frames ({@link sameAsSnapshot}), so an unchanged grid costs no allocation (PERF-05 gate
 * `kit_grid_colliders_alloc_test.ts`) and, unlike a hash, a change is never missed.
 */
export interface GridSnapshot {
  /** Pose (position xyz, rotation xyzw, scale xyz), cellSize, layerHeight, seed, revision. */
  readonly numbers: Float64Array;
  readonly kit: string;
  readonly plane: string;
  /** x, y, z, rotation of every cell, in order. */
  readonly cells: Float64Array;
  /** The piece of every cell, in order. */
  readonly pieces: readonly string[];
}

const SNAPSHOT_NUMBERS = 14;
const CELL_NUMBERS = 4;

type KitGridData = ComponentTypes["kitGrid"];
type TransformData = ComponentTypes["transform"];

/** Rebuilds the colliders of changed grids and forgets grids that are gone. */
export function syncKitGridColliders(
  world: World,
  grids: readonly EntityWith<"transform" | "kitGrid">[],
  kept: Map<EntityId, GridColliders>,
  log: Logger,
): void {
  if (hasStaleEntries(grids, kept)) forgetStaleEntries(world, kept);
  if (grids.length === 0) return;
  const revision = recipesOf(world).revision;
  for (let i = 0; i < grids.length; i++) {
    const grid = grids[i];
    const entry = kept.get(grid.id);
    if (
      entry !== undefined && entry.grid === grid &&
      sameAsSnapshot(entry.snapshot, grid.transform, grid.kitGrid, revision)
    ) continue;
    if (entry !== undefined) despawnAll(world, entry.children);
    kept.set(grid.id, buildColliders(world, grid, revision, log));
  }
}

/**
 * Spawns one grid's colliders. A separate function: a closure in `syncKitGridColliders` would make
 * V8 allocate a context for its captured variables on every call, steady Frames included.
 */
function buildColliders(
  world: World,
  grid: EntityWith<"transform" | "kitGrid">,
  revision: number,
  log: Logger,
): GridColliders {
  const boxes = boxesOf(world, grid, log);
  return {
    grid,
    snapshot: takeSnapshot(grid.transform, grid.kitGrid, revision),
    children: boxes.map((box) => spawnCollider(world, grid, box)),
  };
}

/**
 * True when `kept` holds an entry that is not one of `grids` (despawned, reused id or `kitGrid`
 * removed). Every queried grid is alive with a `kitGrid` and ids are unique, so when each kept
 * entry matches a grid the map has nothing stale. Iterating the Map itself allocates an iterator
 * and an entry array per Frame, so the common case only reads it with `get`.
 */
function hasStaleEntries(
  grids: readonly EntityWith<"transform" | "kitGrid">[],
  kept: Map<EntityId, GridColliders>,
): boolean {
  if (kept.size === 0) return false;
  let current = 0;
  for (let i = 0; i < grids.length; i++) {
    if (kept.get(grids[i].id)?.grid === grids[i]) current++;
  }
  return current !== kept.size;
}

/**
 * Despawns the colliders of grids that are gone, and (M13 §8.2) of an Open World Chunk's grids
 * outside the simulate ring, and forgets them.
 */
function forgetStaleEntries(world: World, kept: Map<EntityId, GridColliders>): void {
  for (const [id, entry] of kept) {
    const grid = entry.grid;
    const streamed = grid.streamedChunk;
    if (
      world.get(id) === grid && grid.kitGrid !== undefined &&
      (streamed === undefined || streamed.detail === "simulate")
    ) continue;
    despawnAll(world, entry.children);
    kept.delete(id);
  }
}

/** Copies everything the boxes depend on (allocates; only when a grid is rebuilt). */
export function takeSnapshot(
  transform: TransformData,
  kitGrid: KitGridData,
  revision: number,
): GridSnapshot {
  const numbers = new Float64Array(SNAPSHOT_NUMBERS);
  writeNumbers(numbers, transform, kitGrid, revision);
  const { cells } = kitGrid;
  const cellNumbers = new Float64Array(cells.length * CELL_NUMBERS);
  const pieces: string[] = [];
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const at = i * CELL_NUMBERS;
    cellNumbers[at] = cell.x;
    cellNumbers[at + 1] = cell.y;
    cellNumbers[at + 2] = cell.z;
    cellNumbers[at + 3] = cell.rotation;
    pieces.push(cell.piece);
  }
  return { numbers, kit: kitGrid.kit, plane: kitGrid.plane, cells: cellNumbers, pieces };
}

/** The current numbers of the grid being compared (reused: no allocation per Frame). */
const currentNumbers = new Float64Array(SNAPSHOT_NUMBERS);

/**
 * True when nothing the boxes depend on changed since `snapshot` (allocation-free, exact). The
 * comparisons are inline: passing fractional numbers to a helper boxes them in V8's mid tier.
 */
export function sameAsSnapshot(
  snapshot: GridSnapshot,
  transform: TransformData,
  kitGrid: KitGridData,
  revision: number,
): boolean {
  if (snapshot.kit !== kitGrid.kit || snapshot.plane !== kitGrid.plane) return false;
  writeNumbers(currentNumbers, transform, kitGrid, revision);
  const numbers = snapshot.numbers;
  for (let i = 0; i < SNAPSHOT_NUMBERS; i++) {
    const before = numbers[i];
    const now = currentNumbers[i];
    // NaN equals NaN here: a stored NaN must not rebuild the grid every Frame.
    if (before !== now && (before === before || now === now)) return false;
  }
  const { cells } = kitGrid;
  const keptCells = snapshot.cells;
  const pieces = snapshot.pieces;
  if (pieces.length !== cells.length) return false;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const at = i * CELL_NUMBERS;
    if (
      keptCells[at] !== cell.x || keptCells[at + 1] !== cell.y || keptCells[at + 2] !== cell.z ||
      keptCells[at + 3] !== cell.rotation || pieces[i] !== cell.piece
    ) return false;
  }
  return true;
}

function writeNumbers(
  out: Float64Array,
  transform: TransformData,
  kitGrid: KitGridData,
  revision: number,
): void {
  const { position: p, rotation: r, scale: s } = transform;
  out[0] = p.x;
  out[1] = p.y;
  out[2] = p.z;
  out[3] = r.x;
  out[4] = r.y;
  out[5] = r.z;
  out[6] = r.w;
  out[7] = s.x;
  out[8] = s.y;
  out[9] = s.z;
  out[10] = kitGrid.cellSize;
  out[11] = kitGrid.layerHeight;
  out[12] = kitGrid.seed;
  out[13] = revision;
}

/**
 * The boxes of one grid, or none (logged) when its Kit Set cannot be resolved. Cells that break
 * TAE7913 (duplicates, out of order) are logged and built deduplicated and sorted, as render
 * draws them (`checkedKitGrid`), so colliders and pieces stay one per cell.
 */
function boxesOf(
  world: World,
  grid: Entity & { kitGrid: KitGridData },
  log: Logger,
): KitColliderBox[] {
  if (grid.kitGrid.kit === "" || grid.kitGrid.cells.length === 0) return [];
  const kitGrid = checkedCells(grid.id, grid.kitGrid, log);
  try {
    return kitGridBoxes(kitGrid, kitSetShape(world, grid.id, kitGrid));
  } catch (error) {
    if (!isToyArtError(error)) throw error;
    log.warn(error);
    return [];
  }
}

/** `kitGrid`, or a copy with its cells deduplicated and sorted after a logged TAE7913. */
function checkedCells(id: EntityId, kitGrid: KitGridData, log: Logger): KitGridData {
  try {
    validateKitCells(`Entity ${id}`, kitGrid.cells);
    return kitGrid;
  } catch (error) {
    if (!isToyArtError(error)) throw error;
    log.warn(error);
    return { ...kitGrid, cells: sortKitCells(kitGrid.cells) };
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
