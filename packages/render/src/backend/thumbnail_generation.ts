/**
 * The Generation Pool behind Recipe and Toy Figure thumbnails (M22 §10): a Recipe job on the
 * thumbnail square (no overrides, no avoid shapes, the Generation Cache allowed) and the
 * `toyFigure@1` Generator with the archetype's random spec at the seed. Null when the World has
 * no generation support (a Game without the procgen Plugin): those thumbnails then fail with
 * `captureFailed`.
 *
 * @module
 */

import type { World } from "@toyart/core";
import {
  type GeneratedMesh,
  generationPoolOf,
  type RecipeOutput,
  recipesOf,
} from "@toyart/procgen";
import { randomToyFigureSpec, toyFigureParams } from "@toyart/procgen/generators";
import type { ThumbnailGeneration } from "../thumbnails/thumbnail_generated.ts";
import { hasGenerationSupport } from "./generated/generated_content.ts";
import { generatorsOf } from "./scatter/world_generators.ts";

/** Pool group of thumbnail jobs. */
const THUMBNAIL_GROUP = "thumbnails";
/** The Toy Figure Generator's name (`toyFigure@1`). */
const TOY_FIGURE_GENERATOR = "toyFigure";

/** The World's thumbnail generation, or null without generation support. */
export function poolThumbnailGeneration(world: World): ThumbnailGeneration | null {
  if (!hasGenerationSupport(world)) return null;
  return {
    async recipe(name, seed, sizeM) {
      const library = recipesOf(world);
      if (!library.has(name)) throw new Error(`Unknown Recipe "${name}".`);
      const result = await generationPoolOf(world).get().run({
        kind: "recipe",
        recipe: name,
        seed,
        overrides: {},
        input: { size: { x: sizeM, y: sizeM }, avoid: [] },
        recipes: library.closure(name, { generators: generatorsOf(world), overrides: {} }),
      }, { group: THUMBNAIL_GROUP, cache: true });
      return (result as { readonly output: RecipeOutput }).output;
    },
    async toyFigure(archetype, seed) {
      const result = await generationPoolOf(world).get().run({
        kind: "generator",
        generator: TOY_FIGURE_GENERATOR,
        seed,
        params: toyFigureParams(randomToyFigureSpec(seed, archetype)),
      }, { group: THUMBNAIL_GROUP });
      return (result as { readonly output: { readonly mesh: GeneratedMesh } }).output.mesh;
    },
  };
}
