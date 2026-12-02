/** @jsxImportSource preact */
/**
 * The Recipe groups of the asset browser (EDT-09, M11 contract §13.2): "Project Recipes" and
 * "Engine Recipes" (the shipped Generator Presets) with their tags; rows drag into the viewport
 * like Assets, and a drop spawns a `recipe` Entity ({@link dropRecipeCommand}).
 *
 * @module
 */

import type { VNode } from "preact";
import type { World } from "@toyart/core";
import type { RecipeLibrary, RecipeSummary } from "@toyart/procgen";
import { ASSET_DRAG_TYPE } from "../assets_panel/asset_row.tsx";
import type { ContentContext } from "../save/seams.ts";
import { type RecipeDragData, recipeNameOfAsset, recipeRows } from "./recipe_drop.ts";

/** The World's Recipe library, or null in a Game without procgen. */
export function recipeLibraryOf(world: World): RecipeLibrary | null {
  const has = world.registry.resources().some((resource) => resource.name === "recipes");
  return has ? world.resource("recipes") : null;
}

/**
 * The Recipe name a drop carries: the row's `recipe`, or the name of the Project Recipe Asset
 * `id`; null when the World does not know it.
 */
export function droppedRecipeName(world: World, data: RecipeDragData): string | null {
  const library = recipeLibraryOf(world);
  if (library === null) return null;
  if (data.recipe !== undefined) return library.has(data.recipe) ? data.recipe : null;
  return recipeNameOfAsset(library, data.id);
}

/** One draggable Recipe row with its tags. */
function RecipeRow({ summary }: { readonly summary: RecipeSummary }): VNode {
  const data: RecipeDragData = { id: summary.name, type: "recipe", recipe: summary.name };
  return (
    <li
      draggable
      data-editor-recipe={summary.name}
      title={summary.doc}
      onDragStart={(event) => event.dataTransfer?.setData(ASSET_DRAG_TYPE, JSON.stringify(data))}
    >
      <span class="toyart-editor-glyph" aria-hidden="true">RC</span>
      <span>{summary.name}</span>
      {summary.tags.map((tag) => <span key={tag} class="toyart-editor-badge">{tag}</span>)}
    </li>
  );
}

/** The two Recipe groups, filtered by the browser's search text. */
export function RecipeList(
  { context, query }: { readonly context: ContentContext; readonly query: string },
): VNode | null {
  const library = recipeLibraryOf(context.host.world);
  if (library === null) return null;
  const rows = recipeRows(library, query);
  const group = (title: string, items: readonly RecipeSummary[]) =>
    items.length === 0 ? null : (
      <details open>
        <summary>{title} ({items.length})</summary>
        <ul class="toyart-editor-list">
          {items.map((summary) => <RecipeRow key={summary.name} summary={summary} />)}
        </ul>
      </details>
    );
  return (
    <>
      {group("Project Recipes", rows.project)}
      {group("Engine Recipes", rows.engine)}
    </>
  );
}
