/**
 * Running a Recipe (M11 contract §6.4): a single-Generator Recipe gives one mesh and one instance;
 * a step Recipe runs its steps in order, places Recipes on scatter points and pools their variants
 * so instances share meshes.
 *
 * @module
 */

import { type Seed, SeededRandom, type TerrainField, terrainHeightAt } from "@toyart/core";
import {
  CHUNK_CENTRE_OFFSET,
  criticalAvoidShapes,
  firstTerrain,
} from "../critical/critical_recipe_input.ts";
import type { GeneratorRegistry } from "../generator_registry.ts";
import type { GeneratedMesh } from "../mesh/mesh_data.ts";
import { procgenErrors } from "../procgen_errors.ts";
import { objectSeed, stepSeed, variantSeed } from "../seeds/seed_hierarchy.ts";
import { instanceVariation } from "../variation/variation.ts";
import {
  type AvoidShape,
  DECOR_RECIPE_TAG,
  type MeshLod,
  type RecipeDocument,
  type RecipeInput,
  type RecipeOutput,
  type RecipePlacement,
  type RecipeStep,
  type ScatterPoints,
} from "./recipe_document.ts";
import type { RecipeLibrary } from "./recipe_library.ts";
import { footprintRadius, meshKeyOf, RecipeOutputBuilder } from "./recipe_output.ts";
import { overridesFor, type SplitOverrides, splitOverrides } from "./recipe_overrides.ts";
import { DEFAULT_PLACEMENT_VARIANTS } from "./recipe_rules.ts";
import { resolveGeneratorParams, resolveRecipe } from "./resolve_params.ts";

/** The only Generator a low-detail run keeps (M13 §8.3). */
export const DRESSING_GENERATOR = "terrainDressing";

/** One unscaled, untinted instance at the Recipe origin (rank 0). */
const ORIGIN_INSTANCE = Object.freeze({
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  scale: 1,
  tint: Object.freeze({ dL: 0, dHue: 0 }),
  rank: 0,
});

/** The default Recipe area: 64 × 64 m. */
export const DEFAULT_RECIPE_SIZE = Object.freeze({ x: 64, y: 64 });

/** What runRecipe reads Recipes and Generators from. */
export interface RecipeContext {
  readonly library: RecipeLibrary;
  readonly generators: GeneratorRegistry;
}

/** Options of {@link runRecipe}. */
export interface RunRecipeOptions {
  /** Default: the Recipe's seed, else 0. */
  readonly seed?: Seed;
  /** Override keys: "param", "<stepId>.<param>", "<recipeName>.<param>". */
  readonly overrides?: Readonly<Record<string, unknown>>;
  readonly input?: Partial<RecipeInput>;
}

/** What a step Generator receives: the Recipe input plus the points of `input.points`. */
export interface RecipeStepInput extends RecipeInput {
  readonly points?: ScatterPoints;
}

/** A placed instance's footprint, for later steps' `input.avoid`. */
interface Footprint {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/**
 * Runs a Recipe. A single-Generator Recipe that returns a GeneratedMesh gives one mesh and one
 * batch with one instance at the origin (rank 0); any other output lands in `data` under the
 * Recipe name. A step Recipe runs its steps in order: step seed = stepSeed(seed, step.id); a
 * placement point i picks its Recipe by weight and its variant by objectSeed(stepSeed, i), and its
 * variation by instanceVariation(objectSeed(stepSeed, i), placement.variation); variant v of Recipe
 * r is generated once with variantSeed(stepSeed, r, v). Critical steps without supplied output:
 * TAE7909.
 *
 * With `input.critical` (M12 §12.2): a critical step whose id it holds is skipped (its output is
 * the supplied one); every step avoids the Gameplay Objects' proxies and the layout walls; with a
 * terrain output, placed instances sit at the terrain height and points outside the terrain are
 * dropped. A cosmetic step whose Generator outputs a mesh and that places nothing (terrain
 * dressing) keeps its output in `data` and is also drawn once at the origin, mesh key
 * `<recipe>/<step id>#<step seed>`.
 *
 * With `input.lod` (M13 §10.2) every Generator, placed Recipes included, receives that mesh level
 * of detail and mesh keys carry it. With `input.detail: "low"` (M13 §8.3) only `terrainDressing`
 * steps run, with lod 2; every other step is skipped (a single-Generator Recipe of another
 * Generator gives an empty output). With `input.decor: false` (M23 §6.2) the steps that place only
 * Recipes tagged `decor` are skipped and the points of other steps that pick a `decor` Recipe place
 * nothing (every point draws its own seeded pick, so the other instances are unchanged); the input
 * passed on to Generators drops the flag.
 */
export function runRecipe(
  context: RecipeContext,
  name: string,
  options: RunRecipeOptions = {},
): RecipeOutput {
  const document = context.library.get(name);
  const seed = (options.seed ?? document.seed ?? 0) >>> 0;
  const low = options.input?.detail === "low";
  const lod: MeshLod = low ? 2 : options.input?.lod ?? 0;
  const input: RecipeInput = {
    size: options.input?.size ?? DEFAULT_RECIPE_SIZE,
    avoid: options.input?.avoid ?? [],
    ...(options.input?.critical === undefined ? {} : { critical: options.input.critical }),
    ...(lod === 0 ? {} : { lod }),
    ...(low ? { detail: "low" as const } : {}),
  };
  const skipDecor = options.input?.decor === false;
  const overrides = splitOverrides(options.overrides ?? {});
  const out = new RecipeOutputBuilder();
  if (low && document.generator !== null && document.generator !== DRESSING_GENERATOR) {
    return out.build(); // low detail: nothing but terrain dressing
  }
  if (document.generator !== null) {
    runSingle(context, document, seed, input, overrides, out);
  } else {
    runSteps(context, document, seed, input, overrides, out, skipDecor);
  }
  return out.build();
}

/** A single-Generator Recipe at the origin. */
function runSingle(
  context: RecipeContext,
  document: RecipeDocument,
  seed: Seed,
  input: RecipeInput,
  overrides: SplitOverrides,
  out: RecipeOutputBuilder,
): void {
  const plain = { ...overrides.plain, ...overridesFor(overrides, document.name) };
  const resolved = resolveRecipe(context.library, context.generators, document.name, {
    seed,
    overrides: plain,
  });
  const generator = context.generators.get(resolved.generator);
  const output = context.generators.run(resolved.generator, seed, resolved.params, {
    ...input,
    recipes: resolved.recipes,
  });
  if (generator.output !== "mesh") {
    out.addData(document.name, output);
    return;
  }
  const key = meshKeyOf(document.name, seed, input.lod ?? 0);
  out.addMesh(key, output as GeneratedMesh);
  out.addInstance(key, ORIGIN_INSTANCE);
}

/** A step Recipe: steps in order, placements on points. */
function runSteps(
  context: RecipeContext,
  document: RecipeDocument,
  seed: Seed,
  input: RecipeInput,
  overrides: SplitOverrides,
  out: RecipeOutputBuilder,
  skipDecor: boolean,
): void {
  const outputs = new Map<string, unknown>();
  const footprints = new Map<string, Footprint[]>();
  const criticalAvoid = criticalAvoidShapes(input.critical);
  const terrain = firstTerrain(input.critical);
  for (const step of document.steps) {
    if (input.detail === "low" && step.generator !== DRESSING_GENERATOR) continue;
    if (skipDecor && placesOnlyDecor(context.library, step)) continue;
    const seedOfStep = stepSeed(seed, step.id);
    const avoid: AvoidShape[] = [...input.avoid, ...criticalAvoid];
    for (const earlier of step.input.avoid) {
      for (const footprint of footprints.get(earlier) ?? []) {
        avoid.push({
          kind: "circle",
          center: { x: footprint.x, y: footprint.z },
          radius: footprint.radius,
        });
      }
    }
    const points = step.input.points === null ? undefined : outputs.get(step.input.points);
    const stepInput: RecipeStepInput = {
      ...input,
      avoid,
      ...(points === undefined ? {} : { points: points as ScatterPoints }),
    };
    const output = runStep(context, document, step, seedOfStep, stepInput, overrides);
    outputs.set(step.id, output);
    const generator = context.generators.has(step.generator)
      ? context.generators.get(step.generator)
      : null;
    if (step.place.length === 0) {
      out.addData(step.id, output);
      // A mesh step that places nothing (terrain dressing) is drawn once at the origin (M13 E).
      if (generator?.output === "mesh" && step.side === "cosmetic") {
        const key = meshKeyOf(`${document.name}/${step.id}`, seedOfStep, input.lod ?? 0);
        out.addMesh(key, output as GeneratedMesh);
        out.addInstance(key, ORIGIN_INSTANCE);
      }
      continue;
    }
    const placeOn = generator?.output === "points" ? output : points;
    footprints.set(
      step.id,
      placeInstances(
        context,
        document,
        step,
        seedOfStep,
        asPoints(document, step, placeOn),
        overrides,
        out,
        terrain,
        input.lod ?? 0,
        skipDecor,
      ),
    );
  }
}

/** True when `recipe` is a known Recipe tagged `decor` (M23 §6.2). */
export function isDecorRecipe(library: RecipeLibrary, recipe: string): boolean {
  return library.has(recipe) && library.get(recipe).tags.includes(DECOR_RECIPE_TAG);
}

/** True when a step places Recipes and every one of them is tagged `decor` (M23 §6.2). */
export function placesOnlyDecor(library: RecipeLibrary, step: RecipeStep): boolean {
  if (step.place.length === 0) return false;
  for (const placement of step.place) if (!isDecorRecipe(library, placement.recipe)) return false;
  return true;
}

/** Runs one step's Generator (or takes a critical step's supplied output). */
function runStep(
  context: RecipeContext,
  document: RecipeDocument,
  step: RecipeStep,
  seed: Seed,
  input: RecipeStepInput,
  overrides: SplitOverrides,
): unknown {
  if (step.side === "critical") {
    const supplied = input.critical?.[step.id];
    if (supplied === undefined) {
      throw procgenErrors.criticalStepOnClient({ recipe: document.name, step: step.id });
    }
    return supplied;
  }
  const generator = context.generators.get(step.generator);
  if (generator.version !== step.generatorVersion) {
    throw procgenErrors.generatorVersionMismatch({
      recipe: `${document.name} (step ${step.id})`,
      generator: generator.name,
      expected: generator.version,
      actual: step.generatorVersion,
    });
  }
  const params = resolveGeneratorParams(
    generator,
    [step.params, overridesFor(overrides, step.id)],
    seed,
    `${document.name} (step ${step.id})`,
  );
  return context.generators.run(generator.name, seed, params, input);
}

/** Checks that a step's placement points are ScatterPoints; TAE7904 otherwise. */
function asPoints(document: RecipeDocument, step: RecipeStep, value: unknown): ScatterPoints {
  const points = value as Partial<ScatterPoints> | undefined;
  if (
    points?.positions instanceof Float32Array && points.ranks instanceof Float32Array &&
    points.positions.length === points.ranks.length * 2
  ) {
    return points as ScatterPoints;
  }
  throw procgenErrors.invalidRecipe({
    name: document.name,
    reason: `step "${step.id}" places Recipes but has no points to place them on`,
  });
}

/**
 * Places the step's Recipes on every point (on `terrain` when given, dropping points outside it);
 * returns their footprints.
 */
function placeInstances(
  context: RecipeContext,
  document: RecipeDocument,
  step: RecipeStep,
  seed: Seed,
  points: ScatterPoints,
  overrides: SplitOverrides,
  out: RecipeOutputBuilder,
  terrain: TerrainField | undefined,
  lod: MeshLod,
  skipDecor = false,
): Footprint[] {
  const weights = step.place.map((placement) => placement.weight);
  const skipped = skipDecor
    ? step.place.map((placement) => isDecorRecipe(context.library, placement.recipe))
    : null;
  const footprints: Footprint[] = [];
  for (let i = 0; i < points.ranks.length; i++) {
    const seedOfPoint = objectSeed(seed, i);
    const random = new SeededRandom(seedOfPoint);
    const pick = random.weightedIndex(weights);
    if (skipped !== null && skipped[pick]) continue; // M23 §6.2: no decor beyond its distance
    const placement = step.place[pick];
    const variant = random.int(0, (placement.variants ?? DEFAULT_PLACEMENT_VARIANTS) - 1);
    const key = variantMesh(context, document, placement, seed, variant, overrides, out, lod);
    const variation = instanceVariation(seedOfPoint, placement.variation ?? {});
    const x = points.positions[i * 2];
    const z = points.positions[i * 2 + 1];
    let y = 0;
    if (terrain !== undefined) {
      if (Math.abs(x) > CHUNK_CENTRE_OFFSET || Math.abs(z) > CHUNK_CENTRE_OFFSET) continue;
      y = terrainHeightAt(terrain, x + CHUNK_CENTRE_OFFSET, z + CHUNK_CENTRE_OFFSET);
    }
    out.addInstance(key, { x, y, z, ...variation, rank: points.ranks[i] });
    footprints.push({ x, z, radius: footprintRadius(out.mesh(key)) * variation.scale });
  }
  return footprints;
}

/** Generates variant `variant` of a placed Recipe once; returns its mesh key. */
function variantMesh(
  context: RecipeContext,
  document: RecipeDocument,
  placement: RecipePlacement,
  seed: Seed,
  variant: number,
  overrides: SplitOverrides,
  out: RecipeOutputBuilder,
  lod: MeshLod,
): string {
  const seedOfVariant = variantSeed(seed, placement.recipe, variant);
  const key = meshKeyOf(placement.recipe, seedOfVariant, lod);
  if (out.hasMesh(key)) return key;
  const resolved = resolveRecipe(context.library, context.generators, placement.recipe, {
    seed: seedOfVariant,
    overrides: overridesFor(overrides, placement.recipe),
  });
  const generator = context.generators.get(resolved.generator);
  if (generator.output !== "mesh") {
    throw procgenErrors.invalidRecipe({
      name: document.name,
      reason: `placed Recipe "${placement.recipe}" does not generate a mesh`,
    });
  }
  const mesh = context.generators.run<GeneratedMesh>(
    resolved.generator,
    seedOfVariant,
    resolved.params,
    {
      size: DEFAULT_RECIPE_SIZE,
      avoid: [],
      recipes: resolved.recipes,
      ...(lod === 0 ? {} : { lod }),
    },
  );
  out.addMesh(key, mesh);
  return key;
}
