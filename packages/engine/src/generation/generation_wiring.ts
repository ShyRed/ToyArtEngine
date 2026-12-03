/**
 * The engine's generation wiring (M11 contract §12): what the engine Plugin adds for procedural
 * content. Its System `engine.kitColliders` keeps the Kit Grid colliders (§12.4; M12 §13.3: not of
 * Kit Grids with `criticalInput`), `engine.criticalContent` and `engine.criticalHold` dress the
 * Level's Critical Data (M12 §13.1, §13.4), and its setup
 * keeps the Project's Recipes registered while the manifest changes (§12.2). The initial
 * registration runs in `start()` before the first Level loads ({@link registerProjectRecipesOf}),
 * so a Level naming a Project Recipe never sees it missing.
 *
 * The code behind them (`generation_glue.ts`) and `@toyart/procgen`'s generation code load through
 * `import()` ({@link loadGeneration}), so they are not in a Game's eager chunks: the engine Plugin's
 * `load` awaits them, so a started Game has them before its first Level.
 *
 * Generation options (`generators`, `generationWorker`, `generationWorkers`) reach the procgen
 * Plugin through `collectPlugins` (`resolve_options.ts`); headless Games run generation inline.
 *
 * Internal module.
 *
 * @module
 */

import {
  type AnySystemDefinition,
  defineSystem,
  type EntityId,
  type EntityWith,
  isToyArtError,
  type Logger,
  type World,
} from "@toyart/core";
import { generatorsLoaded, loadGenerators, recipesOf } from "@toyart/procgen";
import type * as GenerationGlue from "./generation_glue.ts";
import type { GridColliders } from "./kit_grid_colliders.ts";
import {
  createCriticalContentSystem,
  createCriticalHoldSystem,
} from "../critical/critical_systems.ts";

/** The lazily loaded engine generation code. */
export type GenerationGlueModule = typeof GenerationGlue;

let glue: GenerationGlueModule | null = null;
let glueLoad: Promise<GenerationGlueModule> | null = null;

function loadGlue(): Promise<GenerationGlueModule> {
  glueLoad ??= import("./generation_glue.ts").then((module) => (glue = module));
  return glueLoad;
}

/**
 * Loads the engine's generation code and `@toyart/procgen`'s (installed in `world`), once; the
 * engine Plugin's `load` awaits it, so `start()` does too.
 */
export async function loadGeneration(world: World): Promise<GenerationGlueModule> {
  const [module] = await Promise.all([loadGlue(), loadGenerators(world)]);
  return module;
}

/** The engine's generation code once `world`'s generation code is installed, else null. */
export function loadedGeneration(world: World): GenerationGlueModule | null {
  return glue !== null && generatorsLoaded(world) ? glue : null;
}

const requested = new WeakSet<World>();

/** Starts {@link loadGeneration} for a System that found it missing (once per World). */
export function requestGeneration(world: World, log: Logger): void {
  if (requested.has(world)) return;
  requested.add(world);
  loadGeneration(world).catch((error: unknown) =>
    log.warn(
      isToyArtError(error)
        ? error
        : `The generation code did not load: ${
          error instanceof Error ? error.message : String(error)
        }`,
    )
  );
}

const KIT_COLLIDERS_DOC =
  "Keeps runtime fixed box colliders (Entities without a uid, never saved) for the cells of every kitGrid Entity without criticalInput.";

/** True when a grid belongs to an Open World Chunk outside the simulate ring. */
function someOutsideSimulate(grids: readonly EntityWith<"transform" | "kitGrid">[]): boolean {
  for (let i = 0; i < grids.length; i++) {
    const marker = grids[i].streamedChunk;
    if (marker !== undefined && marker.detail !== "simulate") return true;
  }
  return false;
}

/**
 * Creates `engine.kitColliders` (the Kit Grid colliders System, §12.4) for one Game. M13 §8.2: an
 * Open World Chunk's Edit Layer Kit Grids (`streamedChunk`) collide only while the Chunk is in the
 * simulate ring (`streamedChunk.detail` "simulate").
 */
function createKitGridCollidersSystem(): AnySystemDefinition {
  const kept = new Map<EntityId, GridColliders>();
  /** The grids that may collide, rebuilt only in a Frame where some grid may not. */
  const eligible: EntityWith<"transform" | "kitGrid">[] = [];
  return defineSystem({
    // Last in the Frame: no other System's schedule position moves, and it runs while paused.
    phase: "postRender",
    after: ["engine.settingsSave"],
    // M12 §13.3: Kit Grids built from a layout collide through wall boxes only (invariant 6).
    queries: { grids: { with: ["transform", "kitGrid"], without: ["criticalInput"] } },
    doc: KIT_COLLIDERS_DOC,
    run(world, { queries, log }) {
      const all = queries.grids.entities;
      if (all.length === 0 && kept.size === 0) return;
      // Levels (no streamed grids) pass the query's array itself: a steady Frame allocates nothing.
      let grids: readonly EntityWith<"transform" | "kitGrid">[] = all;
      if (someOutsideSimulate(all)) {
        eligible.length = 0;
        for (let i = 0; i < all.length; i++) {
          const marker = all[i].streamedChunk;
          if (marker === undefined || marker.detail === "simulate") eligible.push(all[i]);
        }
        grids = eligible;
      }
      const code = loadedGeneration(world);
      if (code === null) requestGeneration(world, log); // not ready: the engine Plugin's load runs
      else code.syncKitGridColliders(world, grids, kept, log);
    },
  });
}

/** The engine Plugin's generation Systems, by key (one set per Game). */
export function createGenerationSystems(): Readonly<Record<string, AnySystemDefinition>> {
  // A short key: the schedule table pads every row to the longest System name.
  // M12 §13.1, §13.4: Critical Data dressing before the Kit Grid colliders, and the ground hold.
  return {
    criticalContent: createCriticalContentSystem(),
    criticalHold: createCriticalHoldSystem(),
    kitColliders: createKitGridCollidersSystem(),
  };
}

function hasResource(world: World, name: string): boolean {
  return world.registry.resources().some((resource) => resource.name === name);
}

/**
 * Called from the engine Plugin's setup: watches the manifest for added, changed and removed
 * Recipes. Returns the disposer.
 */
export function installGenerationWiring(world: World): () => void {
  if (!hasResource(world, "assets") || !hasResource(world, "recipes")) return () => {};
  const assets = world.resource("assets");
  return assets.onChange((change) => {
    const code = loadedGeneration(world);
    if (code !== null) code.applyRecipeChange(assets, recipesOf(world), change);
    else {
      void loadGeneration(world).then((loaded) =>
        loaded.applyRecipeChange(assets, recipesOf(world), change)
      );
    }
  });
}

/** Registers every Project Recipe of the manifest (awaited by start() before the first Level). */
export async function registerProjectRecipesOf(world: World): Promise<void> {
  if (!hasResource(world, "assets") || !hasResource(world, "recipes")) return;
  const code = await loadGeneration(world);
  await code.registerProjectRecipes(world.resource("assets"), recipesOf(world));
}
