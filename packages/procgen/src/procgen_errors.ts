/**
 * The procgen error catalog (TAE79xx; M03 contract §14, ADR 0038). Docs: docs/errors.md.
 *
 * The codes the startup part raises live in `startup_errors.ts` (so they load with the Game's eager
 * chunks), and the SFX synth's TAE7950 in `sfx/sfx_errors.ts` (so `@toyart/procgen/sfx` stays
 * small); this catalog lists every code, in code order, and is exported by
 * `@toyart/procgen/generators`.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean } from "@toyart/core";
import { startupErrorTemplates as startup } from "./startup_errors.ts";
import { sfxErrorTemplates } from "./sfx/sfx_errors.ts";
import { musicErrorTemplates } from "./music/music_errors.ts";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const procgenErrorTemplates = {
  unknownGenerator: startup.unknownGenerator,
  invalidGenerator: startup.invalidGenerator,
  duplicateGenerator: startup.duplicateGenerator,
  invalidRecipe: errorTemplate<{ name: string; reason: string }>()({
    code: "TAE7904",
    title: "Invalid Recipe",
    level: "error",
    what: (p) => `Recipe "${p.name}": ${p.reason}.`,
    why: () =>
      "Recipes are recipe Data Documents checked against their format and their Generator's params.",
    fix: () => "Fix the Recipe; every problem is listed below.",
  }),
  unknownRecipe: startup.unknownRecipe,
  duplicateRecipe: startup.duplicateRecipe,
  generatorVersionMismatch: errorTemplate<
    { recipe: string; generator: string; expected: number; actual: number }
  >()({
    code: "TAE7907",
    title: "Generator Version mismatch",
    level: "error",
    what: (p) =>
      `Recipe "${p.recipe}" was written for ${p.generator}@${p.actual}, but ${p.generator}@${p.expected} is registered.`,
    why: () => "A Generator Version bump changes what the same params produce.",
    fix: (p) =>
      `Review the Recipe's params against ${p.generator}@${p.expected}, then set generatorVersion to ${p.expected}.`,
  }),
  recipeCycle: errorTemplate<{ chain: readonly string[] }>()({
    code: "TAE7908",
    title: "Recipe cycle",
    level: "error",
    what: (p) => `Recipes reference each other in a loop: ${p.chain.join(" -> ")}.`,
    why: () => "extends and placements must form a tree.",
    fix: () => "Remove one reference of the loop.",
  }),
  criticalStepOnClient: errorTemplate<{ recipe: string; step: string }>()({
    code: "TAE7909",
    title: "Critical step on the client",
    level: "error",
    what: (p) => `Recipe "${p.recipe}", step "${p.step}" is critical.`,
    why: () =>
      "Critical Generators run only on the server; clients receive their output (ADR 0017).",
    fix: () => "Supply the step's output as input.critical, or make the step cosmetic.",
  }),
  invalidMeshData: errorTemplate<{ source: string; reason: string }>()({
    code: "TAE7910",
    title: "Invalid mesh data",
    level: "error",
    what: (p) => `${p.source}: ${p.reason}.`,
    why: () =>
      "Generated meshes are tightly packed typed arrays with valid indices, slots and unit normals.",
    fix: () => "Fix the Generator or the primitive arguments; the problems are listed below.",
  }),
  generationFailed: errorTemplate<{ job: string; seed: number; reason: string }>()({
    code: "TAE7911",
    title: "Generation failed",
    level: "error",
    what: (p) => `Generation job ${p.job} (seed ${p.seed}) failed: ${p.reason}.`,
    why: () => "A Generator threw, a worker failed, or the Generation Pool was disposed.",
    fix: () => "Read the cause below; run the same job with generationWorkers: 0 to debug inline.",
  }),
  invalidGrammar: errorTemplate<{ symbol: string; reason: string }>()({
    code: "TAE7912",
    title: "Invalid grammar",
    level: "error",
    what: (p) => `Grammar rule for "${p.symbol}": ${p.reason}.`,
    why: () =>
      "Grammar sizes are positive numbers, param names or relative weights; depth and shape count are limited.",
    fix: () => "Fix the rule in the Generator Preset's rules.",
  }),
  invalidKitGrid: errorTemplate<{ entity: string; reason: string }>()({
    code: "TAE7913",
    title: "Invalid Kit Grid",
    level: "error",
    what: (p) => `Kit Grid ${p.entity}: ${p.reason}.`,
    why: () =>
      "Kit Grid cells are unique, within range, and the kit names a kitPiece Generator Preset.",
    fix: () => "Repaint the cells or fix the kit name.",
  }),
  invalidBakeMetadata: errorTemplate<{ file: string; reason: string }>()({
    code: "TAE7914",
    title: "Invalid Bake Metadata",
    level: "error",
    what: (p) => `Baked asset ${p.file}: ${p.reason}.`,
    why: () =>
      "A baked GLB records its Recipe, Generator Version, seed and mesh hash so it can be regenerated.",
    fix: () => "Bake it again with deno task procgen:bake.",
  }),
  terrainInputMissing: errorTemplate<{ step: string; source: string }>()({
    code: "TAE7917",
    title: "Terrain input missing",
    level: "error",
    what: (p) =>
      `Step "${p.step}" (terrainDressing) has no terrain output to dress${
        p.source === "" ? "" : ` (source "${p.source}")`
      }.`,
    why: () =>
      "terrainDressing builds its mesh from a terrain output of the Level's Critical Data (input.critical); the client never generates terrain itself.",
    fix: () =>
      "Run the Recipe as a Level Recipe through the Game server, add a critical terrain step before it, or point `source` at the terrain step's id.",
  }),
  unknownLevelRecipe: errorTemplate<{ recipe: string; candidates: readonly string[] }>()({
    code: "TAE7918",
    title: "Unknown Level Recipe",
    level: "error",
    what: (p) => `No Recipe "${p.recipe}" is registered.${formatDidYouMean(p.candidates)}`,
    why: () =>
      "A Level's settings.recipe and a Gameplay Object's visual Recipe name Recipes of the recipes Resource (shipped Generator Presets and the Project's content/recipes/).",
    fix: () =>
      "Fix the name, or add the Recipe file under content/recipes/ and import the content.",
  }),
  unknownLevelRecipeOverride: errorTemplate<
    { recipe: string; key: string; reason: string }
  >()({
    code: "TAE7919",
    title: "Unknown Level Recipe override",
    level: "warn",
    what: (p) => `Level Recipe "${p.recipe}": override "${p.key}" is ignored: ${p.reason}.`,
    why: () =>
      'Level Recipe override keys are "<stepId>.<param>": the step must exist in the Recipe and, for cosmetic steps, the param in its Generator\'s schema.',
    fix: () => "Fix or remove the override in the Level's Generation settings.",
  }),
  invalidBakeSpec: errorTemplate<{ site: string; problems: readonly string[] }>()({
    code: "TAE7963",
    title: "Invalid Texture Bake spec",
    level: "error",
    what: (p) => `${p.site}: invalid Texture Bake spec:\n- ${p.problems.join("\n- ")}`,
    why: () =>
      "A bake names one of the eight Bake Recipes (BAKE_RECIPES) and only that recipe's params, each in its range.",
    fix: () => "Fix the listed fields; see docs/procedural-art.md for each recipe's params.",
  }),
  invalidToyFigureSpec: errorTemplate<{ site: string; problems: readonly string[] }>()({
    code: "TAE7964",
    title: "Invalid Toy Figure spec",
    level: "error",
    what: (p) => `${p.site}: invalid Toy Figure spec:\n- ${p.problems.join("\n- ")}`,
    why: () =>
      "A Toy Figure spec names an archetype (humanoid or critter), proportions 0–1, parts from FIGURE_PARTS and Palette Slot colours.",
    fix: () => "Fix the listed fields, or leave spec null to fill one from the seed.",
  }),
  figureOverBudget: errorTemplate<
    { archetype: string; detail: number; triangles: number; budget: number }
  >()({
    code: "TAE7965",
    title: "Toy Figure over its triangle budget",
    level: "error",
    what: (p) =>
      `A ${p.archetype} Toy Figure at detail ${p.detail} has ${p.triangles} triangles; the budget is ${p.budget}.`,
    why: () => "Every figure must stay within QualitySettings.figureTriangles for its detail.",
    fix: () => "This is a Generator bug: lower the part tessellation for that detail level.",
  }),
  invalidImpostorVariants: errorTemplate<{ name: string; problems: readonly string[] }>()({
    code: "TAE7966",
    title: "Invalid Impostor Variants",
    level: "error",
    what: (p) => `Recipe "${p.name}": invalid impostorVariants:\n- ${p.problems.join("\n- ")}`,
    why: () =>
      'impostorVariants is an integer 1–16 and only an Impostor Recipe ("impostor": true) has Impostor Variants (M23 §4.6).',
    fix: () => 'Set an integer 1–16 next to "impostor": true, or remove impostorVariants.',
  }),
  generatorsNotLoaded: startup.generatorsNotLoaded,
  invalidGenerationPoolSize: startup.invalidGenerationPoolSize,
  invalidSfxPreset: sfxErrorTemplates.invalidSfxPreset,
  invalidMusicStyle: musicErrorTemplates.invalidMusicStyle,
  invalidToyInstrument: musicErrorTemplates.invalidToyInstrument,
  invalidMusicScore: musicErrorTemplates.invalidMusicScore,
} as const;

/** Typed factories for every procgen error. */
export const procgenErrors = defineErrors(procgenErrorTemplates);
