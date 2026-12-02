/**
 * Runtime Entities from one Chunk's Critical Data (M12 contract §13.1, ADR 0085): the Level Recipe
 * Entity, the terrain heightfield, one Entity per Gameplay Object with a proxy or a visual Recipe,
 * wall boxes and the layout's Kit Grids. Every Entity is named `critical <kind>`, has no `uid`
 * (never saved, hidden from the hierarchy) and no `parent` (placed in World space).
 *
 * Collision comes from Critical Data only (invariant 6): the Kit Grids carry `criticalInput`, so
 * `engine.kitColliders` skips them, and walls collide through {@link wallBoxes}.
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
  type Vec3,
  type World,
} from "@toyart/core";
import { heightfieldFromTerrain, proxyCollider, wallBoxes } from "@toyart/physics";
import { recipesOf, variantSeed } from "@toyart/procgen";
import { procgenErrors, sortKitCells } from "@toyart/procgen/generators";
import type { CriticalRuntime } from "./critical_runtime.ts";

/** Name prefix of every runtime Entity built from Critical Data. */
export const CRITICAL_ENTITY_PREFIX = "critical ";

type KitCell = { x: number; y: number; z: number; piece: "auto"; rotation: number };
type Overrides = Readonly<Record<string, number | string | boolean>>;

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
export function clearCriticalEntities(world: World, runtime: CriticalRuntime): void {
  for (const entity of runtime.entities) {
    if (world.get(entity.id) === entity) world.despawn(entity);
  }
  runtime.entities.length = 0;
  runtime.recipeEntity = null;
  runtime.colliders = 0;
  runtime.objects = 0;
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
  runtime: CriticalRuntime,
  chunk: CriticalChunk,
  dressing: CriticalDressing,
  log: Logger,
): void {
  const origin = { x: chunk.chunk.x * 64, y: 0, z: chunk.chunk.z * 64 };
  const centre = { x: origin.x + 32, y: 0, z: origin.z + 32 };
  const input = { chunkX: chunk.chunk.x, chunkZ: chunk.chunk.z, revision: chunk.revision };
  if (dressing.recipe !== null) {
    runtime.recipeEntity = spawn(world, runtime, "levelRecipe", {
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
  if (terrain !== undefined) {
    spawn(world, runtime, "terrain", {
      transform: { position: centre },
      rigidBody: { kind: "fixed" },
      collider: heightfieldFromTerrain(terrain.data),
    });
    runtime.colliders++;
  }
  for (const step of chunk.outputs) {
    if (step.output.kind !== "placements") continue;
    for (const object of step.output.data.objects) {
      spawnObject(world, runtime, object, origin, dressing.seed, log);
    }
  }
  const layout = findOutput(chunk, "layout");
  if (layout !== undefined) spawnLayout(world, runtime, layout.data, origin, dressing.seed, input);
}

function spawnObject(
  world: World,
  runtime: CriticalRuntime,
  object: GameplayObject,
  origin: Vec3,
  seed: number,
  log: Logger,
): void {
  if (object.type === "spawnPoint") return; // exposed by game.critical.spawnPoints()
  const collider = proxyCollider(object.proxy);
  const visual = visualRecipe(world, runtime, object.recipe, log);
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
    data.recipe = { recipe: visual, seed: variantSeed(seed, visual, object.variantSeed % 4) };
  }
  if (collider !== null) {
    data.rigidBody = { kind: "fixed" };
    data.collider = collider;
    runtime.colliders++;
  }
  spawn(world, runtime, "object", data);
  runtime.objects++;
}

/** The visual Recipe name, or null for none or an unknown one (TAE7918 once per name). */
function visualRecipe(
  world: World,
  runtime: CriticalRuntime,
  name: string,
  log: Logger,
): string | null {
  if (name === "") return null;
  if (recipesOf(world).has(name)) return name;
  if (!runtime.unknownRecipes.has(name)) {
    runtime.unknownRecipes.add(name);
    log.warn(procgenErrors.unknownLevelRecipe({ recipe: name, candidates: [] }));
  }
  return null;
}

function spawnLayout(
  world: World,
  runtime: CriticalRuntime,
  layout: LayoutGrid,
  origin: Vec3,
  seed: number,
  input: { chunkX: number; chunkZ: number; revision: number },
): void {
  for (const box of wallBoxes(layout)) {
    spawn(world, runtime, "wall", {
      transform: {
        position: { x: origin.x + box.center.x, y: box.center.y, z: origin.z + box.center.z },
      },
      rigidBody: { kind: "fixed" },
      collider: { shape: { kind: "box", size: box.size } },
    });
    runtime.colliders++;
  }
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
    spawn(world, runtime, "kitGrid", {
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

function spawn(
  world: World,
  runtime: CriticalRuntime,
  kind: string,
  data: Record<string, unknown>,
): Entity {
  const entity = world.spawn(
    { ...data, name: { value: CRITICAL_ENTITY_PREFIX + kind } } as SpawnData,
  );
  runtime.entities.push(entity);
  return entity;
}
