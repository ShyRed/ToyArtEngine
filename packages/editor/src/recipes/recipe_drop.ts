/**
 * Recipes in the asset browser (EDT-09, M11 contract §13.2): the Recipe rows (the Project's Recipe
 * Assets and the shipped Generator Presets, listed as "Engine Recipes", with tags) and the one
 * command a drop into the viewport runs: it spawns `{ transform, recipe: { recipe, seed: <random
 * uint32>, overrides: {}, size: { x: 64, y: 64 } } }` at the drop point.
 *
 * @module
 */

import { commandLabels } from "../commands/command_labels.ts";
import type { Vec3, World } from "@toyart/core";
import type { RecipeLibrary, RecipeOrigin, RecipeSummary } from "@toyart/procgen";
import type { EntityDocument } from "@toyart/world";
import { DROP_SNAP_M } from "../assets_panel/asset_actions.ts";
import type { CommandFactories, PrefabTools } from "../save/content_tools.ts";
import type { EditorCommandLike } from "../save/seams.ts";

/** Area a dropped step Recipe covers (the `recipe` Component default), m. */
export const DROPPED_RECIPE_SIZE = { x: 64, y: 64 } as const;

/** The drag data of a Recipe row: `{ id, type: "recipe", recipe }` under the asset drag type. */
export interface RecipeDragData {
  readonly id: string;
  readonly type: "recipe";
  /** The Recipe name (an Asset ID row resolves it on drop when absent). */
  readonly recipe?: string;
}

/** The Recipes of `library` by origin, each sorted by name, filtered by `query`. */
export function recipeRows(
  library: Pick<RecipeLibrary, "list">,
  query: string,
): Readonly<Record<RecipeOrigin, readonly RecipeSummary[]>> {
  const needle = query.trim().toLowerCase();
  const matches = (summary: RecipeSummary) =>
    needle === "" ||
    [summary.name, ...summary.tags].some((text) => text.toLowerCase().includes(needle));
  const all = library.list().filter(matches);
  return {
    project: all.filter((summary) => summary.origin === "project"),
    engine: all.filter((summary) => summary.origin === "engine"),
  };
}

/** The Recipe name of a Project Recipe Asset (its document's envelope `id`), or null. */
export function recipeNameOfAsset(
  library: Pick<RecipeLibrary, "list" | "get">,
  assetId: string,
): string | null {
  for (const summary of library.list()) {
    if (summary.origin !== "project") continue;
    const document = library.get(summary.name) as { readonly id?: string };
    if (document.id === assetId) return summary.name;
  }
  return null;
}

/** A random Recipe seed: a uint32. */
export function randomRecipeSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

/** `value` snapped to `step`. */
function snapped(value: number, step: number): number {
  return step > 0 ? Math.round(value / step) * step : value;
}

/** The entry a Recipe drop spawns at `point` (snapped like dropped Assets). */
export function recipeEntry(
  uid: string,
  recipe: string,
  point: Vec3,
  seed: number,
): EntityDocument {
  return {
    id: uid,
    transform: {
      position: {
        x: snapped(point.x, DROP_SNAP_M),
        y: snapped(point.y, DROP_SNAP_M),
        z: snapped(point.z, DROP_SNAP_M),
      },
    },
    recipe: { recipe, seed, overrides: {}, size: { ...DROPPED_RECIPE_SIZE } },
  } as unknown as EntityDocument;
}

/**
 * The one command a Recipe drop runs, with the new Stable ID (based on the Recipe name). `place`
 * lets the side-scroller layer tools move the entry onto the active layer; `seed` defaults to a
 * random uint32.
 */
export function dropRecipeCommand(input: {
  readonly world: World;
  readonly recipe: string;
  readonly point: Vec3;
  readonly tools:
    & Pick<PrefabTools, "allocateStableId">
    & Pick<CommandFactories, "spawnEntitiesCommand">;
  readonly reserved?: ReadonlySet<string>;
  readonly place?: (entry: EntityDocument) => EntityDocument;
  readonly seed?: number;
}): { readonly uid: string; readonly command: EditorCommandLike } {
  const uid = input.tools.allocateStableId(input.world, input.recipe, input.reserved);
  const entry = recipeEntry(uid, input.recipe, input.point, input.seed ?? randomRecipeSeed());
  const placed = input.place?.(entry) ?? entry;
  return {
    uid,
    command: input.tools.spawnEntitiesCommand([placed], commandLabels.placeAsset(input.recipe)),
  };
}
