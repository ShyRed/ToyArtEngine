# M11 stream E: Tools and CI, notes and deviations

Scope: contract §14.1 (`procgen:preview`), §14.2 (`procgen:bake` CLI), §16 (CI), ADR 0081. Files:
`tools/procgen/**`, the root `deno.json` tasks, `.github/workflows/ci.yml`,
`apps/sandbox/e2e/e2e_shards_test.ts`, the "Procedural recipes" section of
`docs/art-style/asset-authoring.md`.

## Layout

`tools/procgen/` holds more files than §2 lists, to keep each about 300 lines or less:

| File                 | What                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `rasterize.ts`       | The CPU rasterizer (z-buffer, palette × shade, 3-band toon ramp, silhouette edge, 2× SSAA) |
| `preview_view.ts`    | The 3/4 and top cameras, placement math, framing on the bounds                             |
| `preview_palette.ts` | Palette Slots of the shipped Style Presets as linear RGB, the key light direction          |
| `preview_scene.ts`   | One cell: a Recipe run with one seed turned into scene items, triangles and a hash         |
| `contact_sheet.ts`   | The near-square grid of cells                                                              |
| `preview.ts`         | `procgen:preview` (sheets, sidecar, `--glb`, argument parsing)                             |
| `procgen_context.ts` | Shipped Generators and Recipes, or a Project's (`--project`)                               |
| `bake_recipe.ts`     | Shared bake: `resolveRecipe` → the Generator → `writeBakedGlb`; `--override` parsing       |
| `bake.ts`            | `procgen:bake` and `--verify`                                                              |

## Deviations and decisions

- **Branch start.** The stream's worktree branch started at `main`; it was reset to the tip of
  `feat/m11-procedural-building-blocks` (streams A and B integrated) before any work.
- **Kit Set cells show auto-tiled shapes.** For a `kitPiece` Recipe, cell i also overrides `sides`
  with `KIT_PREVIEW_SIDES[i % 9]` (isolated, straight runs, corners, T, cross, ends). With default
  `sides: 0` every cell of a Kit Set showed the same isolated post, which says little about the
  set. Cell i still uses `objectSeed(seed, i)`; the sidecar hashes and `--glb` bakes include the
  override (the GLB's Bake Metadata records it in `params`, so `--verify` passes).
- **Points Recipes.** §14.1 names mesh and step Recipes only; a Recipe whose Generator outputs
  points (`scatter.meadow`) is previewed as a top view of small `felt-grass` markers on a 16 m area
  (`POINTS_PREVIEW_AREA`; the 64 m default makes 20 000 sub-pixel points). A Generator whose output
  is `data` (`cutoutOutline`, `scatterPoints`) cannot be previewed: TAE7904.
- **Generator names.** A Generator name previews through a synthetic seed-less Recipe
  `generator.<kebab of the name>` with empty params, registered in the tool's library (origin
  "engine"), so `recipeParams` (the building's Kit Set) resolve exactly as in a Recipe run. Files
  are still named after the argument (`toyPrimitive.png`).
- **Sidecar.** `seeds`, `triangles` and `hashes` are arrays with one entry per cell. `hashes` are
  `hashGeneratedMesh` for mesh Recipes (equal to the Bake Metadata `meshHash` of the same cell); for
  step Recipes the block hash over every mesh's canonical bytes plus every batch's transforms; for
  points the hash over positions and ranks. `triangles` counts drawn triangles (instances
  multiplied; markers 0). `generator` and `generatorVersion` are null for step Recipes.
- **`--glb`.** Writes `<out>/<argument>.<seed>.glb` for mesh cells only; step and points cells write
  none.
- **Key light.** The direction comes from render's `keyLightDirection`
  (`packages/render/src/lighting/light_params.ts`, imported by path; it imports no three.js) with the
  preset's `lighting.key` and the view's camera yaw (top view: yaw 0). Two-sided lighting: a normal
  facing away from the camera is flipped.
- **TUNED numbers** (all in `rasterize.ts` / `preview_view.ts` / `preview_scene.ts`): toon bands at
  N·L ≥ 0.45 (×1), ≥ 0.05 (×0.82), else ×0.64 leaning 35 % toward the preset's `shadowTint`; edge
  where a neighbour within one output pixel is background or farther by 4 % of the scene's depth
  range, mixed 60 % toward `ink`; 2× supersampling with a box filter; 8 % frame margin; 2 px
  `warm-gray` gutter. Shading is done in linear RGB and encoded to sRGB bytes. PNGs are RGB
  (`encodePng(..., { colorType: "rgb" })`).
- **`procgen:bake`.** `--verify` also accepts `--project` (a Project's own Generators); a missing or
  malformed metadata prints TAE7914 naming the file and exits 1; usage errors exit 2. `--override
  key=value` values are JSON when they parse (`3.2`, `true`, `[1, 2]`), else strings; they go to
  `resolveRecipe` as overrides. Only single-Generator Recipes whose Generator outputs a mesh bake
  (TAE7904 otherwise).
- **`procgen:preview` errors** (unknown Recipe, data output) print the message and exit 1; usage
  errors exit 2.
- **Permissions.** Both tasks run with `--allow-read --allow-write` only.

## Import of baked GLBs (exit criterion 7)

`tools/procgen/bake_test.ts` bakes `house.cottage` and `tree.round-oak` with the CLI, verifies them,
and imports them into a temp Project with `importProject`: **no errors**, so the mesh rules pass and
nothing had to change in `packages/procgen/src/bake`. Two findings, neither a rule failure:

- The encoder reports `quantize: Skipping TEXCOORD_0; out of [0,1] range` (TAE7110 warning) for
  every primitive: generated UVs are in meters (tiling), so the importer keeps them as floats. The
  test allows exactly this warning. If it should go, either `writeBakedGlb` (stream B) writes UVs
  normalized per primitive plus `KHR_texture_transform` (changes the bytes but not the mesh hash,
  which covers the `MeshData`), or the importer files this encoder note as info for baked GLBs.
- `house.cottage` has about 9 100 triangles: inside the building budget (3 000–10 000), but over
  the `prop-` file-name budget (3 000), which the importer warns about. Baked buildings should be
  named with the naming table's `env-` prefix (no budget rule); the test and the docs example do.

## CI

- `deno task ci` runs `deno task procgen:preview --all --out apps/sandbox/e2e/out/procgen` after
  the asset checks and before the build (about 7 s locally for the 22 shipped Generator Presets).
- The `deno` job uploads `apps/sandbox/e2e/out/procgen/` as artifact `procgen-previews`
  (`if: always()`, `if-no-files-found: ignore`, 14 days).
- The `e2e` matrix gains the shard `procgen` (`only: procgen`); `rest` skips `procgen`.
  `e2e_shards_test.ts` checks both and the upload step. Until stream C2's
  `apps/sandbox/e2e/procgen.e2e.ts` is merged the `procgen` shard has no file to run and
  `serve_and_test.ts` exits 1 ("no *.e2e.ts file matches"); it is green once C2 integrates.

## For integration

- `AGENTS.md` (Commands table, the `deno task ci` step list) is outside this stream: add
  `procgen:preview` and `procgen:bake` rows there. The `ci.yml` header comment already mentions the
  preview step.
