/**
 * The palette command "Bake Recipe to GLB" (EDT-09, PROC-17, M11 contract §13.4): for the selected
 * `recipe` Entity with a single-Generator Recipe it generates the mesh (resolveRecipe, then the
 * Generator on the input `runRecipe` gives it, as `regenerate` does), writes a GLB with Bake
 * Metadata (`writeBakedGlb`, §14.2) and uploads it as `<recipe name>-<seed>.glb` through the M08
 * asset upload (§14). Offline or signed out it shows TAE9608's message. Step Recipes are refused
 * with a hint to bake their placed Recipes one by one.
 *
 * @module
 */

import {
  type BakeMetadata,
  type GeneratedMesh,
  type GeneratorRegistry,
  procgenInfo,
  type RecipeLibrary,
} from "@toyart/procgen";
import {
  DEFAULT_RECIPE_SIZE,
  hashGeneratedMesh,
  overridesOf,
  resolveRecipe,
  writeBakedGlb,
} from "@toyart/procgen/generators";
import { uploadFiles } from "../assets_panel/asset_actions.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { editorErrors } from "../editor_errors.ts";
import type { PaletteCommand } from "../extensions/define_extension.ts";
import { contentStateOf } from "../save/content_state.ts";
import type { ContentContext } from "../save/seams.ts";
import { recipeLibraryOf } from "./recipe_list.tsx";

/** Media type of an uploaded GLB. */
const GLB_MEDIA_TYPE = "model/gltf-binary";

/** A finished bake. */
export interface RecipeBake {
  readonly fileName: string;
  readonly glb: Uint8Array;
  readonly metadata: BakeMetadata;
}

/** The outcome of {@link bakeRecipe}: a bake, or why there is none. */
export type RecipeBakeResult =
  | { readonly ok: true; readonly bake: RecipeBake }
  | { readonly ok: false; readonly message: string };

/** The GLB file name of a bake: `<recipe name>-<seed>.glb`. */
export function bakeFileName(recipe: string, seed: number): string {
  return `${recipe}-${seed}.glb`;
}

/**
 * Bakes Recipe `name` with `seed` and plain `overrides`. Step Recipes and Generators that do not
 * output a mesh are refused with a message; resolution errors (TAE79xx) propagate.
 */
export function bakeRecipe(
  library: RecipeLibrary,
  generators: GeneratorRegistry,
  name: string,
  seed: number,
  overrides: Readonly<Record<string, unknown>> = {},
): RecipeBakeResult {
  const document = library.get(name);
  if (document.generator === null) {
    return {
      ok: false,
      message:
        `"${name}" is a step Recipe; bake its placed Recipes one by one (drop each and bake it).`,
    };
  }
  if (generators.get(document.generator).output !== "mesh") {
    return { ok: false, message: `"${name}" does not generate a mesh, so it cannot be baked.` };
  }
  const resolved = resolveRecipe(library, generators, name, { seed, overrides });
  const mesh = generators.run<GeneratedMesh>(resolved.generator, seed, resolved.params, {
    size: DEFAULT_RECIPE_SIZE,
    avoid: [],
    recipes: resolved.recipes,
  });
  const metadata: BakeMetadata = {
    recipe: name,
    generator: resolved.generator,
    generatorVersion: resolved.generatorVersion,
    seed,
    params: resolved.params,
    recipes: library.closure(name, { generators, overrides }),
    meshHash: hashGeneratedMesh(mesh),
    procgenVersion: procgenInfo.version,
  };
  return {
    ok: true,
    bake: { fileName: bakeFileName(name, seed), glb: writeBakedGlb(mesh, metadata), metadata },
  };
}

/** Runs the command in `context`: bake the selected Recipe and upload it. */
async function bakeSelected(context: ContentContext): Promise<void> {
  const state = contentStateOf(context);
  const { world } = context.host;
  const uid = context.session.selection.primary.peek();
  const recipe = uid === null ? undefined : entityByUid(world, uid)?.recipe;
  const library = recipeLibraryOf(world);
  if (recipe === undefined || recipe.recipe === "" || library === null) {
    return state.save.toast("Select a Recipe Entity to bake it to a GLB.");
  }
  const result = bakeRecipe(
    library,
    world.resource("generators"),
    recipe.recipe,
    recipe.seed,
    overridesOf(recipe),
  );
  if (!result.ok) return state.save.toast(result.message);
  const { fileName, glb } = result.bake;
  const uploads = state.uploads;
  if (uploads === null) {
    const reason = "uploads need a Game server and a signed-in Account";
    return state.save.toast(editorErrors.uploadFailed({ file: fileName, reason }).message);
  }
  const report = await uploadFiles({
    client: uploads,
    files: [{ blob: new Blob([glb as BlobPart], { type: GLB_MEDIA_TYPE }), name: fileName }],
    registry: context.host.assets,
    source: { description: "uploads", fetch: (file) => uploads.fetchFile(file) },
  });
  for (const error of report.errors) state.save.toast(error);
  for (const uploaded of report.uploaded) state.save.toast(`Baked ${uploaded.id}`);
}

/** "Bake Recipe to GLB" (`editor.bakeRecipe`). */
export const BAKE_RECIPE_COMMAND: PaletteCommand = {
  id: "editor.bakeRecipe",
  title: "Bake Recipe to GLB",
  run: (context) => bakeSelected(context),
};
