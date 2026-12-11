/**
 * Runtime Entities from one Chunk's Critical Data (M12 contract §13.1, ADR 0085): the Level Recipe
 * Entity, the terrain heightfield, one Entity per Gameplay Object with a proxy or a visual Recipe,
 * wall boxes and the layout's Kit Grids. Every Entity is named `critical <kind>`, has no `uid`
 * (never saved, hidden from the hierarchy) and no `parent` (placed in World space).
 *
 * Collision comes from Critical Data only (invariant 6): the Kit Grids carry `criticalInput`, so
 * `engine.kitColliders` skips them, and walls collide through {@link wallBoxes}.
 *
 * M13 (§8.2): the builders work per Chunk for the Open World too. {@link ChunkBuildOptions} give the
 * name prefix (`"chunk x,z "`), the `streamedChunk` marker and whether colliders are built with the
 * content; {@link buildCriticalColliders} builds an Open World Chunk's colliders separately (the
 * `colliders` unit), from the edited terrain.
 *
 * Loads with the generation code. Internal module.
 *
 * @module
 */

import {
  type CriticalChunk,
  type Entity,
  findOutput,
  type GameplayObject,
  LAYOUT_CELL,
  type LayoutGrid,
  type Logger,
  type SpawnData,
  type TerrainField,
  type Vec3,
  type World,
} from "@toyart/core";
import { heightfieldFromTerrain, proxyCollider, wallBoxes } from "@toyart/physics";
import { recipesOf } from "@toyart/procgen";
import { procgenErrors, sortKitCells } from "@toyart/procgen/generators";
import { criticalPlacementSeed } from "./critical_placement_seed.ts";

/** Name prefix of every runtime Entity built from a Level's Critical Data. */
export const CRITICAL_ENTITY_PREFIX = "critical ";

type KitCell = { x: number; y: number; z: number; piece: "auto"; rotation: number };
type Overrides = Readonly<Record<string, number | string | boolean>>;

/** Where a build puts its Entities and counts (a Level's `CriticalRuntime`, or one Open World Chunk). */
export interface CriticalBuildTarget {
  readonly entities: Entity[];
  recipeEntity: Entity | null;
  colliders: number;
  objects: number;
  /** Recipe names already reported unknown (TAE7918 once per name). */
  readonly unknownRecipes: Set<string>;
}

/** The `streamedChunk.detail` values. */
export type StreamedDetail = "low" | "render" | "simulate";

/** How a build names and marks its Entities (M13 §8.2); the defaults are the M12 Level build. */
export interface ChunkBuildOptions {
  /** Name prefix of every Entity (default {@link CRITICAL_ENTITY_PREFIX}). */
  readonly prefix?: string;
  /** Adds the `streamedChunk` Component (Open World Chunks). */
  readonly streamed?: { readonly x: number; readonly z: number; readonly detail: StreamedDetail };
  /** False builds no colliders (an Open World Chunk's content); default true. */
  readonly colliders?: boolean;
}

/** The name prefix of an Open World Chunk's runtime Entities: `"chunk x,z "`. */
export function chunkEntityPrefix(x: number, z: number): string {
  return `chunk ${x},${z} `;
}

const LEVEL_BUILD: ChunkBuildOptions = /* @__PURE__ */ Object.freeze({});

/** The `recipe` Component's typed overrides of plain values. */
export function typedOverrides(
  overrides: Overrides,
): Record<string, { kind: "number" | "string" | "boolean"; value: never }> {
  const typed: Record<string, { kind: "number" | "string" | "boolean"; value: never }> = {};
  for (const [key, value] of Object.entries(overrides)) {
    typed[key] = { kind: typeof value as "number" | "string" | "boolean", value: value as never };
  }
  return typed;
}

/** Despawns every runtime Entity of the last build. */
export function clearCriticalEntities(world: World, target: CriticalBuildTarget): void {
  for (const entity of target.entities) {
    if (world.get(entity.id) === entity) world.despawn(entity);
  }
  target.entities.length = 0;
  target.recipeEntity = null;
  target.colliders = 0;
  target.objects = 0;
}

/** What the Level Recipe Entity and the object visuals of a build use. */
export interface CriticalDressing {
  /** The Level Recipe Entity's Recipe (the data's); null: no Level Recipe Entity. */
  readonly recipe: string | null;
  /** World seed of the Level Recipe Entity, the object visuals and the Kit Grids. */
  readonly seed: number;
  /** The checked cosmetic overrides of the Level Recipe Entity. */
  readonly cosmetic: Overrides;
}

/** Builds the runtime Entities of `chunk` with `dressing` (after {@link clearCriticalEntities}). */
export function buildCriticalEntities(
  world: World,
  target: CriticalBuildTarget,
  chunk: CriticalChunk,
  dressing: CriticalDressing,
  log: Logger,
  options: ChunkBuildOptions = LEVEL_BUILD,
): void {
  const origin = { x: chunk.chunk.x * 64, y: 0, z: chunk.chunk.z * 64 };
  const centre = { x: origin.x + 32, y: 0, z: origin.z + 32 };
  const input = { chunkX: chunk.chunk.x, chunkZ: chunk.chunk.z, revision: chunk.revision };
  const colliders = options.colliders ?? true;
  if (dressing.recipe !== null) {
    target.recipeEntity = spawn(world, target, options, "levelRecipe", {
      transform: { position: centre },
      recipe: {
        recipe: dressing.recipe,
        seed: dressing.seed,
        overrides: typedOverrides(dressing.cosmetic),
        size: { x: 64, y: 64 },
        avoid: "none",
      },
      criticalInput: input,
    });
  }
  const terrain = findOutput(chunk, "terrain");
  if (terrain !== undefined && colliders) {
    spawnTerrain(world, target, options, centre, terrain.data);
  }
  for (const step of chunk.outputs) {
    if (step.output.kind !== "placements") continue;
    for (const object of step.output.data.objects) {
      const visual = visualRecipe(world, target, object, log);
      spawnObject(world, target, options, object, origin, dressing.seed, visual, colliders);
    }
  }
  const layout = findOutput(chunk, "layout");
  if (layout === undefined) return;
  if (colliders) spawnWalls(world, target, options, layout.data, origin);
  spawnLayoutGrids(world, target, options, layout.data, origin, dressing.seed, input);
}

/**
 * Builds the colliders of an Open World Chunk (the `colliders` unit, M13 §8.2): the heightfield of
 * `terrain` (the Chunk's terrain with its Edit Layer applied; null: none), one collider-only Entity
 * per proxy and the layout's wall boxes. The Chunk's content was built with `colliders: false`.
 */
export function buildCriticalColliders(
  world: World,
  target: CriticalBuildTarget,
  chunk: CriticalChunk,
  terrain: TerrainField | null,
  options: ChunkBuildOptions,
): void {
  const origin = { x: chunk.chunk.x * 64, y: 0, z: chunk.chunk.z * 64 };
  if (terrain !== null) {
    spawnTerrain(world, target, options, { x: origin.x + 32, y: 0, z: origin.z + 32 }, terrain);
  }
  for (const step of chunk.outputs) {
    if (step.output.kind !== "placements") continue;
    for (const object of step.output.data.objects) {
      spawnObject(world, target, options, object, origin, 0, null, true);
    }
  }
  const layout = findOutput(chunk, "layout");
  if (layout !== undefined) spawnWalls(world, target, options, layout.data, origin);
}

function spawnTerrain(
  world: World,
  target: CriticalBuildTarget,
  options: ChunkBuildOptions,
  centre: Vec3,
  terrain: TerrainField,
): void {
  spawn(world, target, options, "terrain", {
    transform: { position: centre },
    rigidBody: { kind: "fixed" },
    collider: heightfieldFromTerrain(terrain),
  });
  target.colliders++;
}

/** One Gameplay Object: its visual Recipe (null: none) and, when `colliders`, its proxy collider. */
function spawnObject(
  world: World,
  target: CriticalBuildTarget,
  options: ChunkBuildOptions,
  object: GameplayObject,
  origin: Vec3,
  seed: number,
  visual: string | null,
  colliders: boolean,
): void {
  if (object.type === "spawnPoint") return; // exposed by game.critical.spawnPoints()
  const collider = colliders ? proxyCollider(object.proxy) : null;
  if (collider === null && visual === null) return;
  const half = object.yaw / 2;
  const data: Record<string, unknown> = {
    transform: {
      position: {
        x: origin.x + object.position.x,
        y: object.position.y,
        z: origin.z + object.position.z,
      },
      rotation: { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) },
    },
  };
  if (visual !== null) {
    // An Impostor Recipe draws one of its Impostor Variants (M23 §4.6); cosmetic only.
    const recipeSeed = criticalPlacementSeed(recipesOf(world), visual, seed, object.variantSeed);
    data.recipe = { recipe: visual, seed: recipeSeed };
  }
  if (collider !== null) {
    data.rigidBody = { kind: "fixed" };
    data.collider = collider;
    target.colliders++;
  }
  spawn(world, target, options, "object", data);
  target.objects++;
}

/** The visual Recipe name, or null for none or an unknown one (TAE7918 once per name). */
function visualRecipe(
  world: World,
  target: CriticalBuildTarget,
  object: GameplayObject,
  log: Logger,
): string | null {
  const name = object.recipe;
  if (name === "" || object.type === "spawnPoint") return null;
  if (recipesOf(world).has(name)) return name;
  if (!target.unknownRecipes.has(name)) {
    target.unknownRecipes.add(name);
    log.warn(procgenErrors.unknownLevelRecipe({ recipe: name, candidates: [] }));
  }
  return null;
}

function spawnWalls(
  world: World,
  target: CriticalBuildTarget,
  options: ChunkBuildOptions,
  layout: LayoutGrid,
  origin: Vec3,
): void {
  for (const box of wallBoxes(layout)) {
    spawn(world, target, options, "wall", {
      transform: {
        position: { x: origin.x + box.center.x, y: box.center.y, z: origin.z + box.center.z },
      },
      rigidBody: { kind: "fixed" },
      collider: { shape: { kind: "box", size: box.size } },
    });
    target.colliders++;
  }
}

function spawnLayoutGrids(
  world: World,
  target: CriticalBuildTarget,
  options: ChunkBuildOptions,
  layout: LayoutGrid,
  origin: Vec3,
  seed: number,
  input: { chunkX: number; chunkZ: number; revision: number },
): void {
  // Kit pieces stand on their cell centre (pivot bottom centre, M11 §9.2).
  const gridPosition = {
    x: origin.x + layout.origin.x + layout.cellSize / 2,
    y: layout.floorY,
    z: origin.z + layout.origin.z + layout.cellSize / 2,
  };
  const floors: KitCell[] = [];
  const walls: KitCell[] = [];
  for (let row = 0; row < layout.rows; row++) {
    for (let column = 0; column < layout.columns; column++) {
      const cell = layout.cells[row * layout.columns + column];
      if (cell === LAYOUT_CELL.empty) continue;
      const kitCell = { x: column, y: 0, z: row, piece: "auto" as const, rotation: 0 };
      (cell === LAYOUT_CELL.wall ? walls : floors).push(kitCell);
    }
  }
  for (const [kit, cells] of [[layout.floorKit, floors], [layout.wallKit, walls]] as const) {
    if (kit === "" || cells.length === 0) continue;
    spawn(world, target, options, "kitGrid", {
      transform: { position: gridPosition },
      kitGrid: {
        kit,
        plane: "xz",
        cellSize: layout.cellSize,
        seed,
        cells: sortKitCells(cells),
      },
      criticalInput: input,
    });
  }
}

/** Spawns one runtime Entity named `prefix + kind` (with `streamedChunk` for Open World Chunks). */
export function spawn(
  world: World,
  target: CriticalBuildTarget,
  options: ChunkBuildOptions,
  kind: string,
  data: Record<string, unknown>,
): Entity {
  const named: Record<string, unknown> = {
    ...data,
    name: { value: (options.prefix ?? CRITICAL_ENTITY_PREFIX) + kind },
  };
  if (options.streamed !== undefined) named.streamedChunk = { ...options.streamed };
  const entity = world.spawn(named as SpawnData);
  target.entities.push(entity);
  return entity;
}
