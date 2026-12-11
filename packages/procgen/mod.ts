/**
 * @toyart/procgen: COSMETIC procedural generators that run on the client (often in Web Workers),
 * seeded from critical data.
 *
 * This entry is the startup API, what a Game needs when it is created; it stays small because it is
 * in every Game's eager chunks:
 *
 * - The Generator contract (PROC-01): `defineGenerator`, the `generators` Resource
 *   (`GeneratorRegistry`) and the Plugin.
 * - The Resources `recipes` (`RecipeLibrary`, `recipesOf`) and `generationPool` (`generationPoolOf`).
 * - `loadGenerators(world)`: loads the generation code (below) and installs the shipped Generators,
 *   the shipped Generator Presets and the `recipe` document format; `start()` awaits it.
 * - The Components `recipe` and `kitGrid`, Kit Piece kinds and tiling modes.
 * - The seed hierarchy (PROC-03).
 * - Every public type of the package, including the types of the generation code.
 *
 * The generation code itself (the shipped Generators, meshes, Generator Presets, Recipe validation,
 * resolution and running, variation, the Generation Pool, GLB bakes and the full error catalog) is
 * `@toyart/procgen/generators`, loaded on demand; the worker side is `@toyart/procgen/worker`.
 *
 * Imports only `@toyart/core` and `@toyart/assets`; no DOM and no three.js, so Generators run in
 * Web Workers. See README.md for what this package must not do. The binding API contracts are
 * docs/architecture/m03-runtime-api.md §5 and docs/architecture/m11-runtime-api.md.
 *
 * @module
 */

// Generator contract and registry (PROC-01).
export type { Generator, GeneratorDefinition, GeneratorOutputKind } from "./src/generator.ts";
export { defineGenerator } from "./src/generator.ts";
export type { GeneratorRegistry, GeneratorSummary } from "./src/generator_registry.ts";
export { createGeneratorRegistry } from "./src/generator_registry.ts";

// The Plugin, its Resources and the lazy generation code (§2, §6.2, §7).
export type { GenerationPoolHandle, ProcgenPluginOptions } from "./src/procgen_plugin.ts";
export { createProcgenPlugin, generationPoolOf, recipesOf } from "./src/procgen_plugin.ts";
export { generatorsLoaded, loadGenerators } from "./src/generators_loading.ts";
// M23 §9.2 (PERF-22): the Generation Pool size from the Capability Report.
export type { GenerationPoolCapabilities } from "./src/worker/generation_pool_size.ts";
export { generationPoolSize } from "./src/worker/generation_pool_size.ts";
export type {
  RecipeClosureOptions,
  RecipeLibrary,
  RecipeOrigin,
  RecipeSummary,
} from "./src/recipes/recipe_library.ts";
export { createRecipeLibrary } from "./src/recipes/recipe_library.ts";

// Components (§6.4, §9.5) and Kit Piece kinds (§9.1).
export { RecipeComponent } from "./src/recipe_component.ts";
export { CriticalInputComponent } from "./src/critical/critical_input_component.ts";
export {
  KIT_CELL_MAX,
  KIT_CELL_MIN,
  KIT_GRID_COLLIDER_NAME,
  KIT_GRID_MAX_CELLS,
  KitGrid,
} from "./src/kit/kit_grid_component.ts";
export type { KitPieceKind, KitTiling } from "./src/kit/kit_piece_kinds.ts";
export {
  KIT_PIECE_KINDS,
  KIT_TILINGS,
  SIDE_EAST,
  SIDE_NORTH,
  SIDE_SOUTH,
  SIDE_WEST,
} from "./src/kit/kit_piece_kinds.ts";

// Seed hierarchy (PROC-03, §4).
export {
  chunkSeed,
  generatorSeed,
  objectSeed,
  paramSeed,
  stepSeed,
  variantSeed,
} from "./src/seeds/seed_hierarchy.ts";

// Types of the generation code (`@toyart/procgen/generators`); type-only, so free at startup.
export type { BuildingInput } from "./src/grammar/building_generator.ts";
export type {
  SfxEnvelope,
  SfxFilter,
  SfxLayer,
  SfxPitch,
  SfxPreset,
  SfxValue,
  SfxVariation,
  SfxWave,
} from "./src/sfx/sfx_types.ts";
export type {
  DrumPiece,
  DrumToyInstrument,
  MotifNote,
  MusicLayerName,
  MusicLayerSpec,
  MusicNote,
  MusicScore,
  MusicSectionSpec,
  MusicSong,
  MusicStyle,
  MusicTempoChange,
  NoteName,
  PitchedToyInstrument,
  ScaleName,
  SongOverrides,
  StyleLayer,
  ToyInstrument,
} from "./src/music/music_types.ts";
export type { GeneratedMesh, MeshBounds, MeshData, MeshSocket } from "./src/mesh/mesh_data.ts";
export type { MeshTransform } from "./src/mesh/mesh_builder.ts";
export type { StaticMergeItem } from "./src/mesh/static_merge.ts";
export type { PrimitiveBase } from "./src/mesh/primitives/primitive_common.ts";
export type { RoundedBoxOptions } from "./src/mesh/primitives/rounded_box.ts";
export type { BevelledCylinderOptions } from "./src/mesh/primitives/bevelled_cylinder.ts";
export type { BlobOptions } from "./src/mesh/primitives/blob.ts";
export type { ExtrusionOptions } from "./src/mesh/primitives/extrusion.ts";
export type { InstanceTint, InstanceVariation } from "./src/variation/variation.ts";
export type {
  AvoidShape,
  InstanceBatch,
  MeshLod,
  RecipeDocument,
  RecipeInput,
  RecipeOutput,
  RecipePlacement,
  RecipeStep,
  ScatterPoints,
  VariationOptions,
} from "./src/recipes/recipe_document.ts";
export type { ResolvedRecipe, ResolveRecipeOptions } from "./src/recipes/resolve_params.ts";
export type { RecipeContext, RecipeStepInput, RunRecipeOptions } from "./src/recipes/run_recipe.ts";
export type { KitCellKey, KitTileShape } from "./src/kit/auto_tile.ts";
export type {
  GrammarFace,
  GrammarPiece,
  GrammarRule,
  GrammarShape,
  GrammarSize,
} from "./src/grammar/grammar_rules.ts";
export type { GenerationJob, GenerationResult } from "./src/worker/generation_job.ts";
export type {
  GenerationJobTiming,
  GenerationPool,
  GenerationPoolOptions,
  GenerationRunOptions,
} from "./src/worker/generation_pool.ts";
export type { BakeMetadata } from "./src/bake/bake_metadata.ts";
// M21 §10, §11, §15 (PROC-33, PROC-34, PROC-35): mesh detail, Texture Bakes, the Generation Cache
// and Toy Figures.
export type { MeshDetailOptions } from "./src/mesh/mesh_detail.ts";
export type { MeshDetail } from "./src/mesh/mesh_data.ts";
export { computeMeshDetail } from "./src/mesh/mesh_detail.ts";
export { MESH_DETAIL_STRIDE, neutralMeshDetail } from "./src/mesh/mesh_data.ts";
export type { BakeParamRange, BakeRecipeId, BakeRecipeInfo } from "./src/bakes/bake_recipes.ts";
export { BAKE_RECIPE_INFO, BAKE_RECIPE_VERSIONS, BAKE_RECIPES } from "./src/bakes/bake_recipes.ts";
export type { TextureBakeSpec } from "./src/bakes/texture_bake_spec.ts";
export { bakeCacheKey, validateBakeSpec } from "./src/bakes/texture_bake_spec.ts";
export type {
  GenerationCache,
  GenerationCacheNamespace,
  GenerationCacheOptions,
  GenerationCacheStats,
} from "./src/cache/generation_cache.ts";
export {
  createNoopGenerationCache,
  GENERATION_CACHE_MAX_BYTES,
  openGenerationCache,
} from "./src/cache/generation_cache.ts";
export type { GenerationCacheOpener, SessionGenerationCache } from "./src/cache/session_cache.ts";
export {
  createSessionGenerationCache,
  sessionGenerationCacheOf,
} from "./src/cache/session_cache.ts";
/** The in-memory Generation Cache: the fake the cache's users test against in Deno (no IndexedDB). */
export { createMemoryGenerationCache } from "./src/cache/memory_cache.ts";
export type {
  FigureBone,
  FigurePartSlot,
  GeneratedFigure,
  ToyFigureArchetype,
  ToyFigureSpec,
} from "./src/figures/toy_figure_spec.ts";
export {
  FIGURE_PARTS,
  TOY_FIGURE_ARCHETYPES,
  TOY_RIG_BONES,
} from "./src/figures/toy_figure_spec.ts";
export type { FaceExpression } from "./src/figures/face_atlas_spec.ts";
export {
  FACE_ATLAS_COLUMNS,
  FACE_ATLAS_ROWS,
  FACE_EXPRESSIONS,
  faceAtlasCell,
} from "./src/figures/face_atlas_spec.ts";
export { faceQuadOf, faceSurfacePoint, HEAD_SCALE } from "./src/figures/face_quad.ts";

// Since M21 (§12.1, §12.4): Grass Field density grids, shared by the grass renderer and the editor.
export type {
  GrassDensityDecode,
  GrassDensityGrid,
  GrassDensitySource,
} from "./src/grass/grass_density.ts";
export {
  decodeGrassDensity,
  densityCoverage,
  encodeGrassDensity,
  grassGridSize,
  paintDensity,
} from "./src/grass/grass_density.ts";
export { procgenInfo } from "./src/package_info.ts";
