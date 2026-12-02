/**
 * Shared state of one building evaluation (internal): the resolved params, the Kit Set's piece
 * params and a cache of generated Kit Piece meshes.
 *
 * @module
 */

import type { Seed } from "@toyart/core";
import { kitPieceMesh } from "../kit/kit_piece_meshes.ts";
import type { KitPieceParams } from "../kit/kit_piece_params.ts";
import type { MeshTransform } from "../mesh/mesh_builder.ts";
import type { MeshData } from "../mesh/mesh_data.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import type { GrammarShape } from "./grammar_rules.ts";

/** Resolved `building@1` params used while placing pieces. */
export interface BuildingParams {
  readonly width: number;
  readonly depth: number;
  readonly floors: number;
  readonly floorHeight: number;
  readonly roof: "gable" | "flat" | "cone";
  readonly roofPitch: number;
  readonly windowChance: number;
  readonly chimney: boolean;
  readonly wallSlot: string;
  readonly roofSlot: string;
  readonly trimSlot: string;
}

/** Roof eaves overhang past the walls (meters, TUNED). */
export const ROOF_OVERHANG = 0.15;
/** Floor slab height when the scope gives none (meters, TUNED). */
export const FLOOR_SLAB_HEIGHT = 0.15;
/** Fence height when the Kit Set is not a fence Kit Set (meters, TUNED). */
export const FENCE_HEIGHT = 0.6;

/** One building evaluation: params, Kit Set and the piece cache. */
export class BuildingContext {
  readonly #cache = new Map<string, MeshData>();
  /** Placed parts, in placement order. */
  readonly parts: MeshData[] = [];

  /** A context for `params` built from the Kit Set `kit`. */
  constructor(
    readonly seed: Seed,
    readonly params: BuildingParams,
    readonly kit: KitPieceParams,
  ) {}

  /** The Kit Set's cell size and wall thickness. */
  get cell(): number {
    return this.kit.cellSize;
  }

  /** Wall thickness, at most half a cell. */
  get thickness(): number {
    return Math.min(this.kit.thickness, this.kit.cellSize / 2);
  }

  /** Generates (once per distinct params) a Kit Piece and places a transformed copy. */
  place(overrides: Partial<KitPieceParams>, transform: MeshTransform): void {
    const params: KitPieceParams = { ...this.kit, ...overrides };
    const key = JSON.stringify(params);
    let mesh = this.#cache.get(key);
    if (mesh === undefined) {
      mesh = kitPieceMesh(params, this.seed);
      this.#cache.set(key, mesh);
    }
    this.parts.push(transformMesh(mesh, transform));
  }

  /** Places an already built part. */
  add(part: MeshData): void {
    this.parts.push(part);
  }
}

/** The top of a scope (min.y + size.y). */
export function scopeTop(scope: GrammarShape): number {
  return scope.min.y + scope.size.y;
}

/** The center of a scope's footprint. */
export function scopeCenter(scope: GrammarShape): { x: number; z: number } {
  return { x: scope.min.x + scope.size.x / 2, z: scope.min.z + scope.size.z / 2 };
}
