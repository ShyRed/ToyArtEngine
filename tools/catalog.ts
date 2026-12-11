/**
 * Engine catalog tool (DEV-14, M04 §9.3). Writes `schemas/engine-catalog.json`, the `engineCatalog`
 * document of a headless Game with every engine Plugin (canonical JSON, committed, checked by
 * `codegen:check`), so agents read every Plugin, Component, System, Resource, event, Behavior,
 * Generator, Action, document format, asset type and error code without running anything.
 *
 * With `--project <dir>` it builds the Game from that folder's `toyart.project.ts` instead (engine
 * and project Plugins and Level Scripts) and prints the project catalog to stdout with two extra
 * keys, `levelScripts` and `assets` (from the project manifest); its `recipes` list the shipped
 * Generator Presets plus every `*.recipe.json` under the content folder (M11 §14.3). Nothing is
 * written then, so project catalogs never churn in git.
 *
 * Usage:
 * - `deno task catalog`                        write schemas/engine-catalog.json
 * - `deno task catalog --project apps/demo`    print the demo's project catalog
 * - `deno task codegen:check`                  exit 1 when the committed catalog is stale (CI)
 *
 * `deno run --allow-read --allow-write tools/catalog.ts [--check] [--project <dir>]`
 *
 * @module
 */

import { type AssetManifestDocument, formatDocument, loadDocument } from "@toyart/assets";
import {
  buildEngineCatalog,
  createGame,
  type EngineCatalogDocument,
  type EngineCatalogOptions,
} from "@toyart/engine";
import { editorErrorTemplates } from "../packages/editor/src/editor_errors.ts";
import { audioImportErrorTemplates } from "../packages/assets/src/audio_import_errors.ts";
import { audioRuntimeErrorTemplates } from "@toyart/audio/runtime";
import { kitErrorTemplates } from "../packages/engine/src/kit/kit_errors.ts";
import { navErrorTemplates } from "../packages/world/src/nav/nav_errors.ts";
import { decalErrorTemplates } from "../packages/render/src/decals/decal_errors.ts";
import { controlErrorTemplates } from "../packages/ui/src/widgets/control_errors.ts";
import { deviceLossErrorTemplates } from "../packages/render/src/backend/device_loss/device_loss_errors.ts";
import { qualityStepErrorTemplates } from "../packages/render/src/backend/quality/quality_step_errors.ts";
import { visualFidelityErrorTemplates } from "../packages/render/src/visual_fidelity_errors.ts";
import { touchErrorTemplates } from "../packages/input/src/touch/touch_errors.ts";
import { toggleActionsErrorTemplates } from "../packages/input/src/toggle_actions_errors.ts";
import { colorVisionErrorTemplates } from "../packages/style/src/accessibility/color_vision_errors.ts";
import { platformErrorTemplates } from "../packages/engine/src/platform/platform_errors.ts";
import { frameRateErrorTemplates } from "../packages/engine/src/frame_rate/frame_rate_errors.ts";
import { targetAssistErrorTemplates } from "../packages/engine/src/touch/target_assist_errors.ts";
import { gameSpeedErrorTemplates } from "../packages/engine/src/settings/game_speed_errors.ts";
import { settleErrorTemplates } from "../packages/engine/src/work/settle_errors.ts";
import { figureErrorTemplates } from "../packages/engine/src/figures/figure_errors.ts";
import { uiAssetErrorTemplates } from "../packages/ui/src/ui_asset_errors.ts";
import type { RecipeDocument } from "@toyart/procgen";
import {
  installGenerators,
  procgenErrorTemplates,
  RECIPE_FILE_SUFFIX,
  recipeFormat,
} from "@toyart/procgen/generators";
import { MANIFEST_FILE, readFileOrNull, scanContent } from "./assets/content_files.ts";
import { parseManifest } from "./assets/manifest_writer.ts";
import {
  findProjects,
  type FoundProject,
  projectArgument,
  REPOSITORY_ROOT,
} from "./assets/projects.ts";

/**
 * The error catalogs the engine cannot import statically: the editor's TAE96xx (M08 §20; the
 * engine loads the editor through a dynamic import only), procgen's TAE79xx (M11 §2; it loads
 * with the generation code, `@toyart/procgen/generators`), the audio errors only the lazy runtime
 * raises (`@toyart/audio/runtime`) and the audio import errors only the importer raises (M14);
 * M16 adds the opt-in kit's, the nav code's, the lazy decal renderer's and the control widgets'.
 */
const CATALOG_OPTIONS: EngineCatalogOptions = {
  errorCatalogs: [
    { pkg: "editor", templates: editorErrorTemplates },
    { pkg: "procgen", templates: procgenErrorTemplates },
    { pkg: "audio", templates: audioRuntimeErrorTemplates },
    { pkg: "assets", templates: audioImportErrorTemplates },
    // M16 §2.3: the kit, nav, decal and control widget errors load only with that code.
    { pkg: "engine", templates: kitErrorTemplates },
    { pkg: "world", templates: navErrorTemplates },
    { pkg: "render", templates: decalErrorTemplates },
    { pkg: "ui", templates: controlErrorTemplates },
    // M18 §2.3: catalogs next to the code that raises them (kept out of the eager catalogs).
    { pkg: "render", templates: deviceLossErrorTemplates },
    { pkg: "render", templates: qualityStepErrorTemplates },
    // M21 §2.3, §19: the lazy backend's environment, bake, pipeline budget and grass codes.
    { pkg: "render", templates: visualFidelityErrorTemplates },
    { pkg: "input", templates: touchErrorTemplates },
    { pkg: "input", templates: toggleActionsErrorTemplates },
    { pkg: "style", templates: colorVisionErrorTemplates },
    { pkg: "engine", templates: platformErrorTemplates },
    { pkg: "engine", templates: frameRateErrorTemplates },
    { pkg: "engine", templates: targetAssistErrorTemplates },
    { pkg: "engine", templates: gameSpeedErrorTemplates },
    // M24 §10: the settle errors (TestWorld.settle(), the e2e settle helpers).
    { pkg: "engine", templates: settleErrorTemplates },
    // M22 §20: the font and icon codes (ui) and the Toy Figure portrait code (engine).
    { pkg: "ui", templates: uiAssetErrorTemplates },
    { pkg: "engine", templates: figureErrorTemplates },
  ],
};

/** Output file of the engine catalog, relative to the repository root. */
export const ENGINE_CATALOG_OUTPUT = "schemas/engine-catalog.json";

/** A project catalog: the engine catalog of the project's Game plus its Level Scripts and Assets. */
export interface ProjectCatalogDocument extends EngineCatalogDocument {
  /** Registered Level Script names, sorted. */
  readonly levelScripts: readonly string[];
  /** Every Asset of the project manifest, sorted by ID (empty without a manifest). */
  readonly assets: readonly { readonly id: string; readonly type: string }[];
}

/**
 * Canonical text of the engine catalog (a headless Game with the engine Plugins only, its
 * generation code loaded so the M11 Generators and the shipped Generator Presets are listed).
 */
export function engineCatalogText(): string {
  const game = createGame({ headless: true });
  try {
    installGenerators(game.world);
    return formatDocument(buildEngineCatalog(game, CATALOG_OPTIONS));
  } finally {
    game.stop();
  }
}

/** The project manifest, or null when the project has none yet. */
async function readProjectManifest(project: FoundProject): Promise<AssetManifestDocument | null> {
  const bytes = await readFileOrNull(new URL(MANIFEST_FILE, project.contentRoot));
  if (bytes === null) return null;
  return parseManifest(MANIFEST_FILE, new TextDecoder().decode(bytes));
}

/**
 * Every `*.recipe.json` under the project's content folder, loaded with the `recipe` format (a
 * file that fails validation throws its TAE7201 listing the problems), sorted by path.
 */
export async function projectRecipes(project: FoundProject): Promise<RecipeDocument[]> {
  const files = (await scanContent(project.contentRoot))
    .filter((file) => file.toLowerCase().endsWith(RECIPE_FILE_SUFFIX));
  const recipes: RecipeDocument[] = [];
  for (const file of files) {
    const text = await Deno.readTextFile(new URL(file, project.contentRoot));
    recipes.push(loadDocument(recipeFormat, text, { registry: null, file }));
  }
  return recipes;
}

/**
 * The catalog of one Project: engine + project Plugins, Level Scripts, manifest Assets, and the
 * shipped plus the Project's Recipes.
 */
export async function projectCatalog(project: FoundProject): Promise<ProjectCatalogDocument> {
  const manifest = await readProjectManifest(project);
  const recipes = await projectRecipes(project);
  const game = createGame({ headless: true, project: project.definition });
  try {
    installGenerators(game.world); // the shipped Generator Presets register before the Project's
    const library = game.world.resource("recipes");
    for (const recipe of recipes) library.register(recipe, "project");
    const assets = manifest === null ? {} : manifest.assets;
    return {
      ...buildEngineCatalog(game, CATALOG_OPTIONS),
      levelScripts: [...game.world.resource("levelScripts").names()],
      assets: Object.keys(assets).sort().map((id) => ({ id, type: assets[id].type })),
    };
  } finally {
    game.stop();
  }
}

/** Writes (or with `check` compares) the engine catalog; true when the file was current. */
export async function syncEngineCatalog(
  options: { readonly check: boolean; readonly root?: URL },
): Promise<boolean> {
  const url = new URL(ENGINE_CATALOG_OUTPUT, options.root ?? REPOSITORY_ROOT);
  const text = engineCatalogText();
  let current: string | null = null;
  try {
    current = (await Deno.readTextFile(url)).replaceAll("\r\n", "\n");
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  if (current === text) return true;
  if (!options.check) {
    await Deno.mkdir(new URL(".", url), { recursive: true });
    await Deno.writeTextFile(url, text);
  }
  return false;
}

/** CLI. */
async function main(): Promise<void> {
  const project = projectArgument(Deno.args);
  if (project !== undefined) {
    const [found] = await findProjects({ project });
    console.log(formatDocument(await projectCatalog(found)).trimEnd());
    return;
  }
  const check = Deno.args.includes("--check");
  const current = await syncEngineCatalog({ check });
  if (current) {
    console.log(`${ENGINE_CATALOG_OUTPUT} is up to date.`);
  } else if (check) {
    console.error(`${ENGINE_CATALOG_OUTPUT} is out of date. Run \`deno task codegen\`.`);
    Deno.exit(1);
  } else {
    console.log(`Wrote ${ENGINE_CATALOG_OUTPUT}`);
  }
}

if (import.meta.main) {
  await main();
}
