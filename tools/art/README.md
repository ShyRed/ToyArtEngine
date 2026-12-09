# tools/art

`deno task art:sheet`: the **Art Review sheet** (QA-22), a labelled contact sheet that the project
owner reviews to approve a milestone's look (the Art Review of M21 and M22). Contract:
[m21-runtime-api.md §17.3](../../docs/architecture/m21-runtime-api.md#173-deno-task-artsheet);
guide: [docs/procedural-art.md](../../docs/procedural-art.md#look-targets-and-the-art-review).

```text
deno task art:sheet [--out apps/sandbox/art-sheet/out] [--renderer webgpu|webgl2]
                    [--qualities low,high,ultra] [--url <label>=<url>]... [--no-demo]
                    [--no-editor] [--strict] [--subjects <name>,...]
deno task art:sheet --merge <dir> [--out ...] [--qualities ...] [--no-demo] [--no-editor]
```

## What it does

1. Plans the subjects in row order: the four Look Target Levels (`lookMeadow`, `lookGlade`,
   `lookVillage`, `lookDesert`) at each Quality with frozen render time, the Toy Figure crowd
   (`toyFigureCrowd`), the demo's Levels at each Quality, the default Screens (title, pause,
   settings, from the examples app's `default-screens` example), the editor shell (F1 open on
   `lookVillage`) and every `--url` page at each Quality.
2. Builds the sandbox, the demo and the examples app with automation and serves them with
   `vite preview` (ports 4173–4175), like `deno task visual`.
3. Captures every subject at 960 × 540 in one browser (`apps/sandbox/e2e/art_sheet_capture.ts`).
   `--renderer` defaults to WebGPU in headed Chrome (`TOYART_E2E_CHANNEL`) when it finds a GPU
   adapter, else WebGL2 in headless SwiftShader.
4. Writes to `--out`:
   - `art-sheet.png`: one row per subject, one column per Quality, cells at 480 × 270 with label
     strips;
   - `art-sheet.json`: `{ format: "toyart-art-sheet", version: 1, renderer, qualities, sheet,
     cells, missing, failed }`, each cell with subject, Quality, renderer, adapter, backend, file,
     capture time and the Level's generation load report;
   - `cells/<subject>-<quality>.png` at full size.
5. A subject whose Level does not exist yet is drawn as "missing" (with `--strict` the task fails
   with TAE9724). A page error draws the cell as "failed" and the task exits 1 with TAE9724 naming
   the subject; the sheet is still written.

`--subjects lookGlade,editor` captures a partial sheet of those subjects and builds only the apps
they need. `--merge <dir>` captures nothing: it reads the partial sheets in the subfolders of
`<dir>` (`art_sheet_merge.ts`) and writes the composed sheet to `--out`; a subject that no partial
sheet captured is drawn as "failed" and the task exits 1.

CI's `art-sheet` job runs it on SwiftShader (`--renderer webgl2`) in parts, a few subjects and
Qualities each (a cold Look Target open at `high` takes minutes there; `art_sheet_ci_test.ts`
checks that every cell is in exactly one part), and `art-sheet-merge` uploads the composed
`art-sheet` artifact. The owner reviews that sheet and a real-GPU sheet on the pull request; CI never ticks
the Art Review.

## Files

| File                    | What                                                                          |
| ----------------------- | ----------------------------------------------------------------------------- |
| `art_sheet.ts`          | The CLI: plan, build and serve, capture, compose, write                       |
| `art_sheet_args.ts`     | Pure argument parser (`parseArtSheetArgs`, `DEFAULT_SHEET_QUALITIES`)         |
| `art_sheet_subjects.ts` | Pure subject plan (`planSubjects`, `selectSubjects`, `appsFor`, file names)   |
| `art_sheet_merge.ts`    | `--merge`: reads and merges partial sheets (`mergePartialIndexes`)            |
| `sheet_layout.ts`       | Pure layout: rows, columns, header and label strips as rectangles             |
| `sheet_image.ts`        | Draws the sheet from a layout (box-filtered cells, "missing"/"failed" panels) |
| `bitmap_font.ts`        | A 5 × 7 bitmap font for labels; unknown characters draw as a hollow box       |

Tests: `art_sheet_args_test.ts`, `art_sheet_ci_test.ts`, `art_sheet_layout_test.ts`,
`art_sheet_merge_test.ts` and `bitmap_font_test.ts` run with
`deno task test`; the capture itself needs Playwright and runs only through the task.
