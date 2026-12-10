/**
 * Thumbnails of generated content (M22 §10): a Recipe at a seed and a Toy Figure of an archetype
 * at a seed. Both come from the Generation Pool as {@link GeneratedMesh}es; this module turns the
 * generated output into drawn parts (a mesh with a pose relative to the thumbnail's root), pure
 * and without three.js, so it is tested headless. `thumbnail_generated_build.ts` builds the
 * parts; `backend/thumbnail_generation.ts` runs the jobs.
 *
 * - A Recipe is generated on a {@link THUMBNAIL_RECIPE_SIZE_M} square with no overrides and no
 *   avoid shapes; each instance of each batch (x, y, z, yaw, uniform scale) is one part, at most
 *   {@link MAX_THUMBNAIL_INSTANCES} (the lowest ranks first, as the batches are sorted).
 * - A Toy Figure is its rest-pose mesh (`toyFigure@1` with the archetype's random spec).
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";
import type { GeneratedMesh, RecipeOutput } from "@toyart/procgen";

/** TUNED (M22 §10): the square a Recipe thumbnail is generated on, metres. */
export const THUMBNAIL_RECIPE_SIZE_M = 8;
/** TUNED (M22 §10): most instances one Recipe thumbnail draws. */
export const MAX_THUMBNAIL_INSTANCES = 256;
/** Floats per instance of a batch's `transforms`: x, y, z, yaw, scale. */
const TRANSFORM_FLOATS = 5;

/** A Recipe thumbnail target. */
export interface RecipeThumbnailTarget {
  readonly recipe: string;
  readonly seed: number;
}

/** A Toy Figure thumbnail target. */
export interface ToyFigureThumbnailTarget {
  readonly toyFigure: { readonly archetype: "humanoid" | "critter"; readonly seed: number };
}

/** A thumbnail target drawn from generated content. */
export type GeneratedThumbnailTarget = RecipeThumbnailTarget | ToyFigureThumbnailTarget;

/** Where generated thumbnails get their content (the Generation Pool in a browser backend). */
export interface ThumbnailGeneration {
  /** Runs a Recipe (rejects for an unknown Recipe). */
  recipe(
    name: string,
    seed: number,
    sizeM: number,
  ): Promise<Pick<RecipeOutput, "meshes" | "batches">>;
  /** A Toy Figure's rest-pose mesh. */
  toyFigure(archetype: "humanoid" | "critter", seed: number): Promise<GeneratedMesh>;
}

/** One drawn generated mesh of a thumbnail. */
export interface GeneratedThumbnailPart {
  /** Equal keys mean the same mesh (parts with one key share their geometry). */
  readonly meshKey: string;
  readonly mesh: GeneratedMesh;
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly scale: Vec3;
}

/** True for a Recipe or Toy Figure target (any other target is a mesh Asset or a Prefab). */
export function isGeneratedTarget(target: object): target is GeneratedThumbnailTarget {
  return "recipe" in target || "toyFigure" in target;
}

/** The rotation of `yaw` radians about +Y. */
function yawQuat(yaw: number): Quat {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

/** The parts of a Recipe output (every instance of every batch, capped; see the module doc). */
export function recipeThumbnailParts(
  output: Pick<RecipeOutput, "meshes" | "batches">,
  maxInstances: number = MAX_THUMBNAIL_INSTANCES,
): GeneratedThumbnailPart[] {
  const meshes = new Map(output.meshes.map((item) => [item.key, item.mesh] as const));
  const parts: GeneratedThumbnailPart[] = [];
  for (const batch of output.batches) {
    const mesh = meshes.get(batch.meshKey);
    if (mesh === undefined) continue;
    const count = batch.transforms.length / TRANSFORM_FLOATS;
    for (let index = 0; index < count && parts.length < maxInstances; index++) {
      const at = index * TRANSFORM_FLOATS;
      const t = batch.transforms;
      const scale = t[at + 4];
      parts.push({
        meshKey: batch.meshKey,
        mesh,
        position: { x: t[at], y: t[at + 1], z: t[at + 2] },
        rotation: yawQuat(t[at + 3]),
        scale: { x: scale, y: scale, z: scale },
      });
    }
  }
  return parts;
}

/** The parts of a generated target, through `generation`. */
export async function generatedThumbnailParts(
  target: GeneratedThumbnailTarget,
  generation: ThumbnailGeneration,
): Promise<GeneratedThumbnailPart[]> {
  if ("recipe" in target) {
    const output = await generation.recipe(target.recipe, target.seed, THUMBNAIL_RECIPE_SIZE_M);
    return recipeThumbnailParts(output);
  }
  const { archetype, seed } = target.toyFigure;
  const mesh = await generation.toyFigure(archetype, seed);
  return [{
    meshKey: `toyFigure:${archetype}:${seed}`,
    mesh,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    scale: { x: 1, y: 1, z: 1 },
  }];
}
