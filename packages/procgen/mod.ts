/**
 * @toyart/procgen: COSMETIC procedural generators that run on the client (often in Web Workers),
 * seeded from critical data.
 *
 * - The Generator contract (PROC-01): `defineGenerator`, the `generators` Resource
 *   (`GeneratorRegistry`) and the Plugin that provides it.
 * - The seed hierarchy (PROC-03) and variation helpers (PROC-15).
 * - Recipes and Generator Presets (PROC-02, PROC-16): the `recipe` document format, the `recipes`
 *   Resource, resolution and `runRecipe`.
 * - The Generation Pool (PROC-04): module workers with an inline fallback, the `generationPool`
 *   Resource; the worker side lives in `@toyart/procgen/worker`.
 * - Generated meshes (PROC-05): `MeshData`, `MeshBuilder`, primitives, mesh operations, shading
 *   and hashing.
 * - Shipped Generators: `cutoutOutline@1` (Paper Cutout outlines), `scatterPoints@1` (cosmetic
 *   scatter such as felt tufts) and the M11 Generators `toyPrimitive@1`, `kitPiece@1`,
 *   `building@1`, `plant@1`, `rock@1`, `decorScatter@1`; Kit Piece auto-tiling and the building
 *   grammar.
 * - GLB bakes (PROC-17): `writeBakedGlb`, Bake Metadata and `verifyBake`.
 *
 * Imports only `@toyart/core` and `@toyart/assets`; no DOM and no three.js, so Generators run in
 * Web Workers. See README.md for what this package must not do. The binding API contracts are
 * docs/architecture/m03-runtime-api.md §5 and docs/architecture/m11-runtime-api.md.
 *
 * @module
 */

export type { Generator, GeneratorDefinition, GeneratorOutputKind } from "./src/generator.ts";
export { defineGenerator } from "./src/generator.ts";
export type { GeneratorRegistry, GeneratorSummary } from "./src/generator_registry.ts";
export { createGeneratorRegistry } from "./src/generator_registry.ts";
export type { GenerationPoolHandle, ProcgenPluginOptions } from "./src/procgen_plugin.ts";
export {
  createProcgenPlugin,
  generationPoolOf,
  recipesOf,
  SHIPPED_GENERATORS,
} from "./src/procgen_plugin.ts";
export { cutoutOutline } from "./src/generators/cutout_outline.ts";
export { scatterPoints } from "./src/generators/scatter_points.ts";

// Shipped mesh and points Generators (PROC-06–PROC-09, PROC-11, §8, §9, §10).
export { toyPrimitive } from "./src/primitives/toy_primitive_generator.ts";
export { kitPiece } from "./src/kit/kit_piece_generator.ts";
export type { BuildingInput } from "./src/grammar/building_generator.ts";
export { building } from "./src/grammar/building_generator.ts";
export { plant } from "./src/plants/plant_generator.ts";
export { rock } from "./src/rocks/rock_generator.ts";
export { decorScatter } from "./src/scatter/decor_scatter_generator.ts";

// Generated meshes (PROC-05, §3).
export type { GeneratedMesh, MeshBounds, MeshData, MeshSocket } from "./src/mesh/mesh_data.ts";
export {
  MAX_MESH_PARTS,
  MAX_MESH_SLOTS,
  meshTriangleCount,
  meshVertexCount,
  validateGeneratedMesh,
  validateMeshData,
} from "./src/mesh/mesh_data.ts";
export type { MeshTransform } from "./src/mesh/mesh_builder.ts";
export { MeshBuilder } from "./src/mesh/mesh_builder.ts";
export {
  boundsOf,
  generatedMesh,
  groupByFamily,
  mergeMeshes,
  mirrorMesh,
  setSlot,
  transformMesh,
  unionConvex,
} from "./src/mesh/mesh_ops.ts";
export {
  applyToyShading,
  applyVertexAo,
  applyVerticalGradient,
  VERTEX_AO_DEFAULTS,
  VERTICAL_GRADIENT_DEFAULTS,
} from "./src/mesh/shading.ts";
export { generatedMeshBytes, hashGeneratedMesh } from "./src/mesh/mesh_hash.ts";
export type { StaticMergeItem } from "./src/mesh/static_merge.ts";
export { mergeStaticItems } from "./src/mesh/static_merge.ts";
export type { PrimitiveBase } from "./src/mesh/primitives/primitive_common.ts";
export { PRIMITIVE_DEFAULTS } from "./src/mesh/primitives/primitive_common.ts";
export type { RoundedBoxOptions } from "./src/mesh/primitives/rounded_box.ts";
export { roundedBox } from "./src/mesh/primitives/rounded_box.ts";
export type { BevelledCylinderOptions } from "./src/mesh/primitives/bevelled_cylinder.ts";
export { bevelledCylinder } from "./src/mesh/primitives/bevelled_cylinder.ts";
export { pill } from "./src/mesh/primitives/pill.ts";
export type { BlobOptions } from "./src/mesh/primitives/blob.ts";
export { blob } from "./src/mesh/primitives/blob.ts";
export type { ExtrusionOptions } from "./src/mesh/primitives/extrusion.ts";
export { extrusion } from "./src/mesh/primitives/extrusion.ts";
export { lathe } from "./src/mesh/primitives/lathe.ts";

// Seed hierarchy (PROC-03, §4).
export {
  chunkSeed,
  generatorSeed,
  objectSeed,
  paramSeed,
  stepSeed,
  variantSeed,
} from "./src/seeds/seed_hierarchy.ts";

// Variation (PROC-15, §5).
export type { InstanceTint, InstanceVariation } from "./src/variation/variation.ts";
export {
  instanceVariation,
  jitterGain,
  jitterPitch,
  jitterScale,
  jitterTint,
  jitterYaw,
  pickVariant,
  VARIATION_DEFAULTS,
} from "./src/variation/variation.ts";

// Recipes and Generator Presets (PROC-02, PROC-16, §6).
export type {
  AvoidShape,
  InstanceBatch,
  RecipeDocument,
  RecipeInput,
  RecipeOutput,
  RecipePlacement,
  RecipeStep,
  ScatterPoints,
  VariationOptions,
} from "./src/recipes/recipe_document.ts";
export {
  RECIPE_FORMAT_VERSION,
  recipeFormat,
  recipeJsonSchema,
  validateRecipeDocument,
} from "./src/recipes/recipe_format.ts";
export {
  RECIPE_FILE_SUFFIX,
  RECIPE_NAME_PATTERN,
  recipeNameOfFile,
} from "./src/recipes/recipe_rules.ts";
export type { RecipeLibrary, RecipeOrigin, RecipeSummary } from "./src/recipes/recipe_library.ts";
export { createRecipeLibrary } from "./src/recipes/recipe_library.ts";
export { SHIPPED_RECIPES } from "./src/recipes/shipped_presets.ts";
export type { ResolvedRecipe, ResolveRecipeOptions } from "./src/recipes/resolve_params.ts";
export { resolveRecipe } from "./src/recipes/resolve_params.ts";
export type { RecipeContext, RecipeStepInput, RunRecipeOptions } from "./src/recipes/run_recipe.ts";
export { DEFAULT_RECIPE_SIZE, runRecipe } from "./src/recipes/run_recipe.ts";
export {
  footprintRadius,
  INSTANCE_TINT_FLOATS,
  INSTANCE_TRANSFORM_FLOATS,
  meshKeyOf,
} from "./src/recipes/recipe_output.ts";
export { overridesOf } from "./src/recipes/recipe_overrides.ts";

// Components (§6.4, §9.5) and Kit Piece kinds (§9.1).
export { RecipeComponent } from "./src/recipe_component.ts";
export {
  KIT_CELL_MAX,
  KIT_CELL_MIN,
  KIT_GRID_COLLIDER_NAME,
  KIT_GRID_MAX_CELLS,
  KitGrid,
} from "./src/kit/kit_grid_component.ts";
export type { KitPieceKind, KitTiling } from "./src/kit/kit_piece_kinds.ts";
export type { KitCellKey, KitTileShape } from "./src/kit/auto_tile.ts";
export { autoTile, tileShape } from "./src/kit/auto_tile.ts";
export { compareKitCells, sortKitCells, validateKitCells } from "./src/kit/kit_cells.ts";

// Building grammar (PROC-07, §10).
export type {
  GrammarFace,
  GrammarPiece,
  GrammarRule,
  GrammarShape,
  GrammarSize,
} from "./src/grammar/grammar_rules.ts";
export { COTTAGE_RULES } from "./src/grammar/grammar_rules.ts";
export {
  KIT_PIECE_KINDS,
  KIT_TILINGS,
  SIDE_EAST,
  SIDE_NORTH,
  SIDE_SOUTH,
  SIDE_WEST,
} from "./src/kit/kit_piece_kinds.ts";

// Generation Pool (PROC-04, §7).
export type { GenerationJob, GenerationResult } from "./src/worker/generation_job.ts";
export type {
  GenerationPool,
  GenerationPoolOptions,
  GenerationRunOptions,
} from "./src/worker/generation_pool.ts";
export {
  createGenerationPool,
  defaultGenerationPoolSize,
  MAX_GENERATION_WORKERS,
} from "./src/worker/generation_pool.ts";
export { createDefaultGenerationWorker } from "./src/worker/default_worker_factory.ts";
export { collectTransferables } from "./src/worker/transferables.ts";
export { runGenerationJob } from "./src/worker/inline_runner.ts";

// GLB bake (PROC-17, §14.2).
export type { BakeMetadata } from "./src/bake/bake_metadata.ts";
export { readBakeMetadata } from "./src/bake/bake_metadata.ts";
export { writeBakedGlb } from "./src/bake/write_glb.ts";
export { regenerate, verifyBake } from "./src/bake/bake_mesh.ts";

/** The procgen error catalog (TAE79xx), for sibling engine packages and tools. */
export { procgenErrors, procgenErrorTemplates } from "./src/procgen_errors.ts";
export { procgenInfo } from "./src/package_info.ts";
