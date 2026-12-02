/**
 * The Generators and Recipes the procgen tools work on (M11 §14.1, §14.2): the shipped Generators
 * and Generator Presets, or, with `--project <dir>`, a headless Game of that Project (its Plugins'
 * Generators) plus every `*.recipe.json` under its content folder.
 *
 * @module
 */

import { createGame } from "@toyart/engine";
import {
  createGeneratorRegistry,
  createRecipeLibrary,
  type GeneratorRegistry,
  type RecipeDocument,
  type RecipeLibrary,
} from "@toyart/procgen";
import { installGenerators, SHIPPED_GENERATORS, SHIPPED_RECIPES } from "@toyart/procgen/generators";
import { projectRecipes } from "../catalog.ts";
import { findProjects, type FoundProject } from "../assets/projects.ts";

/** Generators and Recipes for one tool run; call `dispose` when done. */
export interface ProcgenContext {
  readonly generators: GeneratorRegistry;
  readonly library: RecipeLibrary;
  /** The Project's own Recipes (empty without a Project). */
  readonly projectRecipes: readonly RecipeDocument[];
  dispose(): void;
}

/** The shipped Generators and Generator Presets only. */
export function shippedProcgenContext(): ProcgenContext {
  return {
    generators: createGeneratorRegistry(SHIPPED_GENERATORS),
    library: createRecipeLibrary(SHIPPED_RECIPES),
    projectRecipes: [],
    dispose() {},
  };
}

/**
 * The context of `project` (a folder holding `toyart.project.ts`), or the shipped one when
 * `project` is undefined. A Project's Recipes register with origin "project" (TAE7906 on a clash).
 */
export async function loadProcgenContext(project?: string): Promise<ProcgenContext> {
  if (project === undefined) return shippedProcgenContext();
  const [found] = await findProjects({ project });
  return await projectProcgenContext(found);
}

/** The context of a found Project: its headless Game's Generators plus its Recipe files. */
export async function projectProcgenContext(found: FoundProject): Promise<ProcgenContext> {
  const recipes = await projectRecipes(found);
  const game = createGame({ headless: true, project: found.definition });
  try {
    installGenerators(game.world); // the shipped Generators and Presets come first (M11 §2)
    const library = game.world.resource("recipes");
    for (const recipe of recipes) library.register(recipe, "project");
    return {
      generators: game.world.resource("generators"),
      library,
      projectRecipes: recipes,
      dispose: () => game.stop(),
    };
  } catch (error) {
    game.stop();
    throw error;
  }
}
