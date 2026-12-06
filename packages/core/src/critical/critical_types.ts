/**
 * Decoded Critical Data (M12 contract §11.1, ADR 0083): the client-side shapes of the server's
 * Critical Generator outputs for one Chunk. `@toyart/net` decodes `CriticalData` messages into
 * these types and keeps them in the `criticalData` Resource; procgen, physics, render and engine
 * read them. Clients never produce Critical Data (ADR 0017).
 *
 * Units: metres, radians; positions are Chunk-local in x and z (0..64) and absolute in y.
 *
 * @module
 */

import type { Vec3 } from "../ecs/schema.ts";
import type { Seed } from "../random/derive_seed.ts";

/** Edge length of a Chunk in metres (equals `CHUNK_SIZE_M` of `@toyart/world`). */
export const CRITICAL_CHUNK_SIZE_M = 64;

/**
 * Layout cell values (M12 §3.1), one byte per cell of {@link LayoutGrid.cells}. Walls and empty
 * cells block; floor, corridor and door are walkable.
 */
export const LAYOUT_CELL: {
  /** Outside the layout. */
  readonly empty: 0;
  /** A room cell. */
  readonly floor: 1;
  readonly corridor: 2;
  readonly wall: 3;
  readonly door: 4;
} = Object.freeze({ empty: 0, floor: 1, corridor: 2, wall: 3, door: 4 });

/** A Chunk's terrain heights and materials (`TerrainData`, tag 200). */
export interface TerrainField {
  /** Samples per side (spacing `64 / (samples − 1)` m). */
  readonly samples: number;
  /** Heights in metres, samples² floats, row-major (z rows, x columns), Chunk-local. */
  readonly heights: Float32Array;
  /** samples² indices into {@link TerrainField.materialNames}, same order as the heights. */
  readonly materials: Uint8Array;
  readonly materialNames: readonly string[];
}

/** One room of a layout, in cells. */
export interface LayoutRoomData {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  /** "room", "start" or "end" for the built-in Generator. */
  readonly kind: string;
}

/** A grid layout of rooms and corridors (`LayoutData`, tag 201). */
export interface LayoutGrid {
  /** Cell edge in metres. */
  readonly cellSize: number;
  readonly columns: number;
  readonly rows: number;
  /** Chunk-local min corner, metres. */
  readonly origin: { readonly x: number; readonly z: number };
  readonly floorY: number;
  readonly wallHeight: number;
  /** columns · rows {@link LAYOUT_CELL} values, row-major (z rows, x columns). */
  readonly cells: Uint8Array;
  readonly rooms: readonly LayoutRoomData[];
  /** Cosmetic Kit Set for floor, corridor and door cells. */
  readonly floorKit: string;
  /** Cosmetic Kit Set for wall cells. */
  readonly wallKit: string;
}

/** The proxy of a Gameplay Object in metres: box full sizes, sphere radius, capsule radius and full height. */
export type ProxyShapeData =
  | { readonly kind: "none" }
  | { readonly kind: "box"; readonly size: Vec3 }
  | { readonly kind: "sphere"; readonly radius: number }
  | { readonly kind: "capsule"; readonly radius: number; readonly height: number };

/** A Gameplay Object of a placement output (PROC-30). */
export interface GameplayObject {
  /** Index in the step's output, stable for that output. */
  readonly id: number;
  /** "spawnPoint", "tree", "rock", "chest", "resource.ore", ... */
  readonly type: string;
  /** Cosmetic visual Recipe name ("" = none). */
  readonly recipe: string;
  /** Chunk-local x, z and absolute y, metres. */
  readonly position: Vec3;
  /** Radians. */
  readonly yaw: number;
  readonly variantSeed: Seed;
  readonly proxy: ProxyShapeData;
  /** Loot table id ("" = none). */
  readonly loot: string;
}

/** Walkable Data of one Chunk (`WalkableData`, tag 203, `walkable@1`, M16 §10.1). */
export interface WalkableCells {
  /** Cell edge in millimetres. */
  readonly cellSizeMm: number;
  /** Cells along X. */
  readonly width: number;
  /** Cells along Z. */
  readonly depth: number;
  /** Row-major (x fastest), `width × depth` bytes: 0 blocked, 1 or more walkable. */
  readonly cells: Uint8Array;
}

/** One decoded output: a built-in kind, or a Game's own payload by tag. */
export type CriticalOutputData =
  | { readonly kind: "terrain"; readonly data: TerrainField }
  | { readonly kind: "layout"; readonly data: LayoutGrid }
  | {
    readonly kind: "placements";
    readonly data: { readonly objects: readonly GameplayObject[] };
  }
  | { readonly kind: "walkable"; readonly data: WalkableCells }
  | { readonly kind: "game"; readonly tag: number; readonly name: string; readonly data: unknown };

/** One critical step's decoded output. */
export interface CriticalStepOutput {
  readonly stepId: string;
  readonly generator: string;
  readonly generatorVersion: number;
  readonly seed: Seed;
  readonly output: CriticalOutputData;
}

/** The decoded Critical Data of one Chunk at one revision. */
export interface CriticalChunk {
  readonly worldId: string;
  readonly level: string;
  readonly chunk: { readonly x: number; readonly z: number };
  /** Starts at 1 and increases with every regeneration. */
  readonly revision: number;
  /** The Level Recipe's name. */
  readonly recipe: string;
  /** Step outputs in Recipe order. */
  readonly outputs: readonly CriticalStepOutput[];
}

/** Resource "criticalData" (written by net, read by procgen, render and engine). */
export interface CriticalDataStore {
  /** The applied Critical Data of a Chunk. */
  get(chunk: { readonly x: number; readonly z: number }): CriticalChunk | undefined;
  /** The latest failure for a Chunk, cleared by the next CriticalData. */
  failure(
    chunk: { readonly x: number; readonly z: number },
  ): { readonly code: string; readonly message: string } | undefined;
  /** Bumps on every applied CriticalData, CriticalUnavailable or clear. */
  readonly revision: number;
  /** Chunk-local bilinear height (metres) of the first terrain output; undefined without one. */
  heightAt(
    chunk: { readonly x: number; readonly z: number },
    localX: number,
    localZ: number,
  ): number | undefined;
}

/**
 * The name of the `criticalData` Resource: `world.resource(criticalDataKey)` is the
 * {@link CriticalDataStore}. Core declares the type; `@toyart/net`'s Plugin registers the Resource.
 */
export const criticalDataKey = "criticalData" as const;

declare module "../ecs/type_maps.ts" {
  interface ResourceTypes {
    criticalData: CriticalDataStore;
  }
}
