/**
 * Project Recipes (M11 contract §12.2): at start, after the Asset Manifest loads, every manifest
 * entry of type `recipe` is loaded through the document loader and registered in the `recipes`
 * Resource with origin "project". In development a content change (`toyart:content-changed`, which
 * the registry turns into an `onChange` event) registers a changed Recipe again, registers an added
 * one and unregisters a removed one; render then regenerates the Entities whose closure contains it.
 *
 * A document that fails validation logs its TAE code and is skipped. Registering a document equal
 * to the one already registered is skipped, so the library's revision only moves on real changes.
 *
 * Internal module, loaded with the generation code (`generation_glue.ts`).
 *
 * @module
 */

import { getLogger, isToyArtError, type Unsubscribe } from "@toyart/core";
import type { AssetChange, AssetRegistry } from "@toyart/assets";
import type { RecipeDocument, RecipeLibrary } from "@toyart/procgen";
import { procgenErrors, recipeNameOfFile } from "@toyart/procgen/generators";

const log = getLogger("engine");

/** The Recipe names registered per Asset ID, so a renamed or removed file unregisters its name. */
type RegisteredNames = Map<string, string>;

/** One registry's bookkeeping (a Game has one registry and one library). */
const namesByLibrary = new WeakMap<RecipeLibrary, RegisteredNames>();

function namesOf(library: RecipeLibrary): RegisteredNames {
  let names = namesByLibrary.get(library);
  if (names === undefined) {
    names = new Map();
    namesByLibrary.set(library, names);
  }
  return names;
}

/** The document without its envelope fields, for comparing two versions of one Recipe. */
function bodyText(document: RecipeDocument): string {
  const { $schema: _schema, ...body } = document as RecipeDocument & { $schema?: string };
  return JSON.stringify(body);
}

/** Every Asset ID of type `recipe` in the registry's manifest, sorted. */
export function projectRecipeIds(assets: AssetRegistry): string[] {
  return assets.manifest.ids().filter((id) => assets.manifest.entry(id)?.type === "recipe");
}

/** Loads one `recipe` Asset and registers it with origin "project"; problems are logged. */
export async function registerProjectRecipe(
  assets: AssetRegistry,
  library: RecipeLibrary,
  id: string,
): Promise<void> {
  const names = namesOf(library);
  try {
    const document = await assets.document<RecipeDocument>(id);
    const fileName = recipeNameOfFile(assets.manifest.entry(id)?.file ?? "");
    if (fileName !== null && fileName !== document.name) {
      throw procgenErrors.invalidRecipe({
        name: document.name,
        reason: `the file name says "${fileName}"; a Recipe's name equals its file name`,
      });
    }
    const previous = names.get(id);
    if (previous !== undefined && previous !== document.name) {
      library.unregister(previous);
      names.delete(id);
    }
    const unchanged = library.has(document.name) &&
      library.originOf(document.name) === "project" &&
      bodyText(library.get(document.name)) === bodyText(document);
    if (!unchanged) library.register(document, "project");
    names.set(id, document.name);
  } catch (error) {
    log.warn(
      isToyArtError(error)
        ? error
        : `The Recipe ${id} was not registered: ${
          error instanceof Error ? error.message : String(error)
        }`,
    );
  }
}

/** Unregisters the Recipe an Asset ID registered, if any. */
export function unregisterProjectRecipe(library: RecipeLibrary, id: string): void {
  const names = namesOf(library);
  const name = names.get(id);
  if (name === undefined) return;
  names.delete(id);
  if (library.has(name) && library.originOf(name) === "project") library.unregister(name);
}

/** Registers every `recipe` Asset of the manifest (after `assets.ready`). */
export async function registerProjectRecipes(
  assets: AssetRegistry,
  library: RecipeLibrary,
): Promise<void> {
  try {
    await assets.ready;
  } catch {
    return; // the missing manifest is reported by the registry itself
  }
  for (const id of projectRecipeIds(assets)) {
    await registerProjectRecipe(assets, library, id);
  }
}

/**
 * One manifest change: a removed Asset unregisters its Recipe, an added or changed `recipe` Asset
 * registers (again).
 */
export function applyRecipeChange(
  assets: AssetRegistry,
  library: RecipeLibrary,
  change: AssetChange,
): void {
  if (change.kind === "removed") {
    unregisterProjectRecipe(library, change.id);
    return;
  }
  if (assets.manifest.entry(change.id)?.type !== "recipe") return;
  void registerProjectRecipe(assets, library, change.id);
}

/** Keeps the library in step with the manifest: added and changed Recipes register, removed ones unregister. */
export function watchProjectRecipes(assets: AssetRegistry, library: RecipeLibrary): Unsubscribe {
  return assets.onChange((change) => applyRecipeChange(assets, library, change));
}
