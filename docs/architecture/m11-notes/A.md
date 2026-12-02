# M11 stream A (Framework): implementation notes

Deviations from and clarifications of `docs/architecture/m11-runtime-api.md`, with reasons. To be
folded into the contract's "Implementation notes" at integration.

## Seeds (§4)

- The fixture chains its Seeds so one case covers every level: `chunkSeed = chunkSeed(worldSeed,
  chunk)`, `generatorSeed(chunkSeed, generator)`, `objectSeed(generatorSeed, object)`,
  `stepSeed(objectSeed, step)`, `paramSeed(stepSeed, param)`, `variantSeed(stepSeed, recipe,
  variant)`. The contract names the fields but not the parents. 26 cases; the test rewrites the
  file with `deno test -A packages/procgen/src/seeds/ -- --update`.

## Recipe format (§6.1)

- **Project Recipe files carry the envelope `id`** (`recipe.<kebab of the name>`, e.g.
  `recipe.tree-tall-pine`), because every Data Document format with an `assetType` requires one
  (`loadDocument`, M04). Shipped Generator Presets have no `id` (ADR 0077); the JSON Schema makes
  `id` optional for that reason.
- Format problems found while loading a file through `loadDocument` arrive as TAE7201 listing the
  problems (that is how `loadDocument` reports every format's `validate`). `validateRecipeDocument`
  (exported) throws TAE7904 with the same problems; resolution and running throw TAE7904 directly.
- Placements: `weight` is required; `variants` (default 4) and `variation` (default `{}`) may be
  omitted in a file. Every other key of the document and of steps is required.
- `place` is allowed on a step whose Generator is `decorScatter` **or** whose `input.points` names
  an earlier step (it places on those points). The contract only names the first case; the second
  is how `input.points` is useful at all. At run time the points come from the step's own output
  when its Generator's `output` is `"points"`, else from `input.points`; anything that is not
  `ScatterPoints` is TAE7904.
- Step Recipes must have empty `params` and `extends: null` (their params live in steps).

## Library (§6.2)

- Added `originOf(name)` (the catalog and the editor need the origin of one Recipe).
- `closure` has no Generator registry, so it follows every string param (of the Recipe and of its
  steps) whose value names a registered Recipe. That is a superset of the Generators'
  `recipeParams`; an extra Recipe in a job's closure is harmless.
- Registering a document equal to the existing one (envelope ignored) from the other origin keeps
  the existing entry and does not bump `revision`.

## Resolution and running (§6.3, §6.4)

- Recipes named by `recipeParams` resolve with seed `paramSeed(seed, param)`; a loop through them
  is TAE7908 like an `extends` loop.
- Step params follow the same rules as Recipe params (`[min, max]` ranges sampled with
  `paramSeed(stepSeed, param)`, unknown params TAE7904, schema TAE7902); `resolveGeneratorParams`
  is shared by both.
- Generator inputs: a single-Generator Recipe's Generator receives `RecipeInput & { recipes }`
  (the resolved `recipeParams`); a step's Generator receives `RecipeStepInput` (`RecipeInput` with
  the combined avoid shapes, plus `points` when `input.points` is set). Placed variants receive the
  default 64 m area, no avoid shapes and their `recipes`.
- A single-Generator Recipe whose Generator does not output a mesh puts its output into `data`
  under the Recipe name (the contract says such a Recipe "places nothing").
- Avoid footprints of earlier steps are circles of radius `footprintRadius(mesh) × instance scale`,
  where `footprintRadius` is the farthest XZ bounds corner from the pivot.
- As the contract says, a point's Recipe pick, variant and `instanceVariation` all derive from
  `objectSeed(stepSeed, i)`, so the first draws are shared: an instance's yaw correlates with
  which Recipe it picked. Harmless for round props; revisit if a look needs independent yaw.
- `overridesOf` and `splitOverrides` live in `src/recipes/recipe_overrides.ts`; a key is split at
  its last dot (Recipe names contain dots, params never do).

## Generation Pool (§7)

- Jobs are posted to workers **without** transferring their buffers (a merge job's meshes stay
  usable by the caller); results transfer every buffer.
- Default `workerGenerators`: the shipped Generators with the default worker; every registered
  Generator when `createWorker` is given (a Game's own entry is expected to serve them all).
- Inline jobs (size 0, or a Generator the worker lacks) run one at a time from a `setTimeout(0)`,
  so abort, group cancellation and priority order apply to them too. The one-time inline warning is
  TAE7911 logged at `warn` on the `procgen` logger, once per pool.
- A worker that fails with an uncaught error is terminated and replaced; its job rejects TAE7911.
- A cancelled running job rejects at once but stays in `pending` until its worker answers (the
  worker is busy until then).
- `SHIPPED_GENERATORS` moved to `src/shipped_generators.ts` (re-exported unchanged from
  `procgen_plugin.ts` and `mod.ts`) so worker entries import it without the Plugin.
- `@toyart/procgen/worker` is a second export of the package; Client Sync and the template's
  client `deno.json` accept it (`@toyart/procgen/worker` is a Managed Import now).

## Catalog and schemas (§14.3)

- `engineCatalog` is format version 2 with a migration from 1 (adds `recipes: []` and
  `generators[].output: "data"`). The engine catalog has no JSON Schema file (as before), so the
  "schema bump" is the format version only.
- Exit criterion 6: the test writes a minimal Project (a Project Definition and
  `content/recipes/tree.tall-pine.recipe.json`) to a temp folder and calls `projectCatalog`. It
  does **not** add `tree.cone-fir`: the catalog lists Recipes without resolving `extends`, so the
  test passes with the stub preset list now and with stream B's shipped presets later. Committing
  `apps/sandbox/content/recipes/tree.tall-pine.recipe.json` (it needs `assets:import`) is left to
  stream C2, which owns the sandbox content.

## Edits outside the stream's file list (minimal)

- `packages/editor/src/assets_panel/asset_list.ts` and `asset_row.tsx`: `recipe` in the group order
  and a glyph (`RC`), because both are typed over every `AssetType`.
- `templates/content/toyart-game/client/deno.json`: the `@toyart/procgen/worker` Managed Import.
- `server/tests/ToyArtEngine.Server.Tests/ToyArtEngine.Server.Tests.csproj`: links the fixture.
- C# `DocumentIds` is unchanged: Recipes are not Project Documents of the M06 document routes.

## Stubs owned by stream B

`src/generators/mesh_generators.ts` (`MESH_GENERATORS = []`), `src/recipes/shipped_presets.ts`
(`SHIPPED_RECIPES = []`) and `src/mesh/static_merge.ts` (`mergeStaticItems` throws "not
implemented").
