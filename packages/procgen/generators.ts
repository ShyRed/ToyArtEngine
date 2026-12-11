/**
 * @toyart/procgen/generators: the generation code of @toyart/procgen, loaded on demand.
 *
 * Everything that builds, validates or runs generated content lives here, so a Game's eager chunks
 * never carry it: the shipped Generators and their Kit Piece, grammar, plant, rock and scatter
 * code, generated meshes (`MeshBuilder`, primitives, mesh operations, shading, hashing), the shipped
 * Generator Presets, Recipe validation, resolution and running, variation helpers, the Generation
 * Pool, GLB bakes and the full TAE79xx catalog.
 *
 * Engine code imports this subpath only through `import()` (the procgen Plugin's `loadGenerators`)
 * or from modules that are themselves loaded lazily (render's backend, the editor, the generation
 * worker, tools). Game code may import it statically where it needs the values; the startup API
 * (Plugin, Components, Resources, seeds, types) is `@toyart/procgen`. See README.md; the binding
 * contract is docs/architecture/m11-runtime-api.md.
 *
 * @module
 */

// Installing the generation code without import() (tests, tools).
export { installGenerators } from "./src/install_generators.ts";

// Shipped Generators (M03 §5, PROC-06–PROC-09, PROC-11, M11 §8–§10).
export { SHIPPED_GENERATORS } from "./src/shipped_generators.ts";
export { cutoutOutline } from "./src/generators/cutout_outline.ts";
export { scatterPoints } from "./src/generators/scatter_points.ts";
export { toyPrimitive } from "./src/primitives/toy_primitive_generator.ts";
export { kitPiece } from "./src/kit/kit_piece_generator.ts";
export type { BuildingInput } from "./src/grammar/building_generator.ts";
export { building } from "./src/grammar/building_generator.ts";
export { plant } from "./src/plants/plant_generator.ts";
export { rock } from "./src/rocks/rock_generator.ts";
export { decorScatter } from "./src/scatter/decor_scatter_generator.ts";
// Nature Generators (M21 §14.1, PROC-36).
export { mushroom } from "./src/nature/mushroom_generator.ts";
export { cactus } from "./src/nature/cactus_generator.ts";
export { rockStack } from "./src/nature/rock_stack_generator.ts";

// Toy Figures (M21 §15.1, PROC-35): the Generator, its spec rules, the face atlas and the cache codec.
export {
  buildToyFigure,
  FIGURE_TRIANGLE_BUDGETS,
  toyFigure,
} from "./src/figures/toy_figure_generator.ts";
export {
  FIGURE_EYES,
  FIGURE_MOUTHS,
  randomToyFigureSpec,
  toyFigureParams,
  toyFigureSpecOfParams,
  toyFigureSpecProblems,
  validateToyFigureSpec,
} from "./src/figures/toy_figure_rules.ts";
export type { FaceStyle } from "./src/figures/face_atlas_spec.ts";
export {
  FACE_ATLAS_CELL_PX,
  FACE_ATLAS_COLUMNS,
  FACE_ATLAS_ROWS,
  FACE_ATLAS_VERSION,
  faceAtlasCacheKey,
  faceAtlasCell,
  faceAtlasCellPx,
} from "./src/figures/face_atlas_spec.ts";
export { paintFaceAtlas } from "./src/figures/face_atlas_paint.ts";
export { decodeGeneratedFigure, encodeGeneratedFigure } from "./src/figures/figure_codec.ts";
export { RIG, TOY_RIG_PARENTS } from "./src/figures/toy_rig.ts";

// Dressing Critical Data (M12 §12.1, §12.2): terrain mesh, the avoid shapes and terrain of input.critical.
export type { TerrainDressingInput } from "./src/critical/terrain_dressing_generator.ts";
export {
  DEFAULT_TERRAIN_MATERIALS,
  dressingStep,
  FALLBACK_TERRAIN_SLOT,
  LOW_DETAIL_SAMPLES,
  terrainDressing,
} from "./src/critical/terrain_dressing_generator.ts";
export type { CriticalInput } from "./src/critical/critical_recipe_input.ts";
export {
  CHUNK_CENTRE_OFFSET,
  CRITICAL_AVOID_MARGIN,
  criticalAvoidShapes,
  firstLayout,
  firstTerrain,
  isWalkableCell,
  proxyFootprintRadius,
} from "./src/critical/critical_recipe_input.ts";

// Generated meshes (PROC-05, §3).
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
  applyVerticalGradient,
  VERTICAL_GRADIENT_DEFAULTS,
} from "./src/mesh/shading.ts";
export { finishMesh } from "./src/mesh/finish_mesh.ts";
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
export { SHIPPED_RECIPES } from "./src/recipes/shipped_presets.ts";
export type { ResolvedRecipe, ResolveRecipeOptions } from "./src/recipes/resolve_params.ts";
export { resolveRecipe } from "./src/recipes/resolve_params.ts";
export type { RecipeContext, RecipeStepInput, RunRecipeOptions } from "./src/recipes/run_recipe.ts";
export { DEFAULT_RECIPE_SIZE, isDecorRecipe, runRecipe } from "./src/recipes/run_recipe.ts";
export {
  footprintRadius,
  INSTANCE_TINT_FLOATS,
  INSTANCE_TRANSFORM_FLOATS,
  meshKeyOf,
} from "./src/recipes/recipe_output.ts";
export { overridesOf } from "./src/recipes/recipe_overrides.ts";

// Kit Pieces: auto-tiling and cells (§9).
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

// Generation Pool (PROC-04, §7).
export type {
  GenerationJobTiming,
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

/** The full procgen error catalog (TAE79xx), for sibling engine packages and tools. */
export { procgenErrors, procgenErrorTemplates } from "./src/procgen_errors.ts";
