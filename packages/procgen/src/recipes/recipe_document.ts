/**
 * Recipe documents and Recipe run types (PROC-02, PROC-16; M11 contract §6, ADR 0077).
 *
 * @module
 */

import type { CriticalOutputData, Vec2 } from "@toyart/core";
import type { GeneratedMesh } from "../mesh/mesh_data.ts";

/** A `recipe` Data Document (`*.recipe.json`, format version 1). */
export interface RecipeDocument {
  readonly type: "recipe";
  readonly formatVersion: 1;
  /**
   * `<kind>.<name>`: lower-case kebab segments joined by dots, at least two. Equals the file name
   * before ".recipe.json" (TAE7904). Unique across the engine and the Project (TAE7906).
   */
  readonly name: string;
  readonly doc: string;
  /** Searchable tags for the editor and the catalog ("tree", "kit", "village"). */
  readonly tags: readonly string[];
  /** Single-Generator Recipe: the Generator name; null for a step Recipe. */
  readonly generator: string | null;
  /** The Generator Version the params were written for (TAE7907); null exactly when generator is null. */
  readonly generatorVersion: number | null;
  /** A Recipe of the same Generator whose params this one starts from; null for none. */
  readonly extends: string | null;
  /** uint32, or null for a Generator Preset (the user supplies the seed). */
  readonly seed: number | null;
  /** Partial Generator params; number params may be `[min, max]` ranges sampled by the seed. */
  readonly params: Readonly<Record<string, unknown>>;
  /** Non-empty exactly when generator is null. */
  readonly steps: readonly RecipeStep[];
  /**
   * Optional (M21 §13, REN-39): true marks the Recipe's output as an Impostor species (one Recipe
   * name plus variant seed): beyond the Impostor distance its instances draw as cards baked from
   * the mesh. Absent = false; the format stays version 1.
   */
  readonly impostor?: boolean;
  /**
   * Optional (M23 §4.6): how many Impostor Variants (fixed seeds) the derived placements of this
   * Impostor Recipe share, an integer 1–16; only with `impostor: true` (TAE7966). Absent = the
   * render default `IMPOSTOR_VARIANTS_DEFAULT` (6); the format stays version 1.
   */
  readonly impostorVariants?: number;
}

/** One step of a step Recipe. */
export interface RecipeStep {
  /** camelCase, unique in the Recipe. */
  readonly id: string;
  /** `cosmetic` runs on the client; `critical` runs in C# on the server (M12), refused by clients (TAE7909). */
  readonly side: "cosmetic" | "critical";
  readonly generator: string;
  readonly generatorVersion: number;
  readonly params: Readonly<Record<string, unknown>>;
  /** Earlier steps this step reads: `points` to place on, `avoid` to keep clear of. */
  readonly input: { readonly points: string | null; readonly avoid: readonly string[] };
  /** What to place on each output point; empty = the step's output is data only. */
  readonly place: readonly RecipePlacement[];
}

/** Per-instance variation options (PROC-15); absent fields use the defaults of §5. */
export interface VariationOptions {
  /** Max yaw jitter in degrees. Default 180. */
  readonly yawDegrees?: number;
  /** Relative scale jitter. Default 0.15. */
  readonly scale?: number;
  /** OKLab lightness jitter. Default 0.04. */
  readonly lightness?: number;
  /** Hue jitter in degrees. Default 4. */
  readonly hueDegrees?: number;
}

/** A Recipe placed on a step's points. */
export interface RecipePlacement {
  /** A single-Generator Recipe (usually a Generator Preset). */
  readonly recipe: string;
  /** Relative weight (> 0). */
  readonly weight: number;
  /** Distinct meshes generated for this Recipe in this step (1..16, default 4). */
  readonly variants: number;
  readonly variation: VariationOptions;
}

/** A shape scatter must avoid, in the Recipe Entity's local XZ (meters). */
export type AvoidShape =
  | { readonly kind: "circle"; readonly center: Vec2; readonly radius: number }
  | { readonly kind: "rect"; readonly min: Vec2; readonly max: Vec2 }
  | { readonly kind: "segment"; readonly a: Vec2; readonly b: Vec2; readonly halfWidth: number };

/** What a Recipe runs on. */
export interface RecipeInput {
  /** Area in local XZ (y is the Z extent), centered on the origin, meters. Default { x: 64, y: 64 }. */
  readonly size: Vec2;
  /** Shapes scatter must avoid (gameplay objects, paths, Kit Grid cells). */
  readonly avoid: readonly AvoidShape[];
  /**
   * Outputs of critical steps supplied by the server (M12 §12.2): the Chunk's decoded Critical
   * Data by step id; absent offline and for Recipes that are not a Level Recipe.
   */
  readonly critical?: Readonly<Record<string, CriticalOutputData>>;
  /**
   * Mesh level of detail for Cosmetic Generators (M13 §10.2): 0 full (default), 1 reduced, 2
   * lowest. `plant`, `rock` and `terrainDressing` honour it; other Generators ignore it. Placed
   * Recipes inherit it; mesh keys of lod 1 and 2 carry it (`<recipe>#<seed>@lod<n>`).
   */
  readonly lod?: MeshLod;
  /**
   * `"low"` (M13 §8.3): only the Recipe's `terrainDressing` steps run, with lod 2, from a Chunk
   * Summary; every other step (scatter, plants, rocks, Kit steps, critical steps) is skipped.
   * Default `"full"`.
   */
  readonly detail?: "full" | "low";
  /**
   * Since M23 (§6.2): `false` places no Recipe tagged {@link DECOR_RECIPE_TAG}: steps that place
   * only such Recipes are skipped, and the points of other steps that pick one place nothing (an
   * Open World Chunk beyond the decor cull distance). Default `true`.
   */
  readonly decor?: boolean;
}

/** The Recipe tag that marks placed content as decor (thinned, faded, culled by distance). */
export const DECOR_RECIPE_TAG = "decor";

/** A mesh level of detail: 0 full, 1 reduced, 2 lowest (M13 §10.2). */
export type MeshLod = 0 | 1 | 2;

/** Output of a `decorScatter` step: Poisson-disc points with a density rank each. */
export interface ScatterPoints {
  /** 2 floats per point, local XZ, meters. */
  readonly positions: Float32Array;
  /** Uniform [0, 1) per point; density thins by rank. */
  readonly ranks: Float32Array;
}

/** The instances of one mesh key. */
export interface InstanceBatch {
  readonly meshKey: string;
  /** 5 floats per instance: x, y, z (local, meters), yaw (radians), uniform scale. */
  readonly transforms: Float32Array;
  /** 2 floats per instance: dL, dHue (degrees). */
  readonly tints: Float32Array;
  /** Uniform [0, 1) per instance; instances are sorted by rank ascending. */
  readonly ranks: Float32Array;
  /** Footprint radius of the mesh in XZ (for avoid), meters. */
  readonly radius: number;
}

/** What running a Recipe produces. */
export interface RecipeOutput {
  /** Distinct meshes by key `<recipe>#<variant seed hex>`, sorted by key. */
  readonly meshes: readonly { readonly key: string; readonly mesh: GeneratedMesh }[];
  /** One batch per mesh key, sorted by key. */
  readonly batches: readonly InstanceBatch[];
  /** Data outputs of steps without `place`, by step id. */
  readonly data: Readonly<Record<string, unknown>>;
}
