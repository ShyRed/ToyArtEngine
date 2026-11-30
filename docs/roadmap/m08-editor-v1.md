# M08 Editor v1

**Status:** done (CI green on PR #16; merged 2026-11-30) · **Depends on:** [M02](m02-physics-and-controllers.md), [M06](m06-server-foundations.md) · **Features:** 22 · [Roadmap](README.md)

## Goal

Press F1 in a running Game to enter Edit Mode: simulation pauses, Entities can be selected, moved,
inspected and turned into Prefabs, every change is undoable, and Levels save to the server. Pressing F1
again resumes play from the edited state.

## Why now

From here on content is authored, not hand-written. Procedural Recipes (M11, M12), Open World editing
(M13) and the starter games (M16) all extend this editor; its schema-driven inspector also validates the
Component schemas from M01-M04 against real use.

## Scope

| Area              | Feature IDs                                    | Notes                                                                                                              |
| ----------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Shell and loading | EDT-01, EDT-02, EDT-14, EDT-18, PERF-09        | Lazy load on F1, play controls + restore pre-play state, shipping policy, command palette (Ctrl+K), code splitting |
| Level editing     | EDT-03, EDT-04, EDT-05, EDT-15, EDT-25, REN-25 | Picking, gizmos with 0.25 m / 15° snapping and 2.5D axis lock, hierarchy, editor camera, side-scroller layer tools |
| Data editing      | EDT-06, EDT-08, EDT-12, EDT-16, EDT-17, EDT-19 | Schema-driven inspector, Prefab editing, undo/redo, style editor, physics editing, editor extensions               |
| Content and save  | EDT-07, EDT-13, EDT-22, EDT-24, EDT-26         | Asset browser with upload, save with revision check + diff, problems panel, Level management, Behavior hot reload  |

## Deliverables

The binding design is the [M08 runtime API contract](../architecture/m08-runtime-api.md) with
ADRs 0063–0066; the user guide is [docs/editor.md](../editor.md).

- `packages/editor` (Preact + `@preact/signals`): the session with Edit State, Test Runs and play
  controls; Editor Commands with undo and gestures; Selection; screen-space SVG Gizmos with
  snapping and the 2.5D axis lock; the editor camera; hierarchy and the schema-driven inspector;
  Editor Extensions (`defineEditorExtension`); shortcuts and the command palette; save, conflict
  dialog, document diff and Drafts; Levels and Level settings; the asset browser with upload;
  Prefab editing; Style, physics, layer and problems panels; the TAE96xx catalog. It never
  imports `@toyart/engine` or three.js
  ([ADR 0063](../adr/0063-edit-mode-edits-the-authored-level.md),
  [ADR 0064](../adr/0064-screen-space-gizmos-and-a-render-view-override.md)).
- `@toyart/engine`: `createGame({ editor: "dev" | "ship" | false })`, `game.editor`
  (`EditorControl`), the F1 key listener, the Editor Host, the editor loader behind a build-time
  literal, Project `editor.extensions`, the uploads-manifest merge at start, Style Preset document
  registration, Project hot reload and the editor members of the Automation API.
- Render seams: `pick`, `pickRect`, `screenRay` (REN-25), `setSelectionOutline`,
  `setViewOverride`/`currentView`, `setEditorHidden`/`setEditorLocked`, `thumbnail`.
- Engine seams elsewhere: modifier bindings and `matchesShortcut` with the `editor` Actions
  (input), `syncNow`/`layerNames` and debug lines while held (physics), `syncHierarchy` and
  `Registry.hotReplace` (core), `equalWorldDumps`, `restoreWorldDump`, `allocateStableId`, Prefab
  save and overrides, `diffDocuments`/`mergeDocuments`, `runLevelScript` and **Level format v3**
  with its migration (world), `projectDocuments`/`projectAssets` (net), `mergeManifest` (assets),
  `stylePresetDocumentFormat` (style), the editor Overlay layer (ui).
- Server: `GET /api/projects/{id}/assets/manifest` (the uploads manifest).
- `toyartVite({ editor: true })` (the build opt-in) and the dev HMR transform of the Project
  Definition. No prebuilt editor bundle: `ToyArtEngine.Client` ships the editor as TS source like
  every package ([ADR 0065](../adr/0065-editor-ships-as-ts-source-behind-a-build-opt-in.md)).
- Saving with revision checks, client-side three-way merge and local Drafts
  ([ADR 0066](../adr/0066-editor-saves-with-client-side-merge-and-drafts.md)).
- Tests: the exit-criteria tests of contract §21.1, the e2e files `editor.e2e.ts`,
  `editor_server.e2e.ts` and `editor_dev.e2e.ts` in new CI shards `editor` and `editor-server`, `check:bundle`
  editor markers, and the F1 step of `deno task template:smoke` in the generated Game.
- Docs: `docs/editor.md`, the TAE96xx range and TAE1115 in `docs/errors.md`, the CONTEXT.md terms
  (Edit State, Test Run, Editor Command, Selection, Gizmo, View Override, Draft, Editor
  Extension), the overview's editor section, the template's README and AGENTS.md.

## Exit criteria

- The production build's initial bundle contains no editor code; F1 loads the editor chunk on demand.
- Entering Edit Mode stops ticks; Play resumes; stopping a test run restores the pre-play state exactly
  (deep-equal World dump).
- 100 random edits followed by 100 undos return a World deep-equal to the start; a gizmo drag is one undo step.
- E2E: open editor, box-select two props, move them 2 m with snapping, save, reload the page: props are at
  the new positions and, in Development, the Level JSON in `content/` changed.
- Saving with a stale revision shows a diff and offers merge or overwrite.
- A production build without the opt-in contains no editor; with the opt-in, entering Edit Mode requires
  the `editor` role.
- Editing a Behavior's TS file re-registers it without losing unsaved Level edits.
- The inspector renders every built-in Component without custom code.

## Demo

In the template Game, press F1, create a new side-scroller Level, place Prefabs on the XY plane with
cutout background layers, tweak the Style Preset Blend, save, press F1 and play the result.

## Feature status

From the [M08 runtime API contract](../architecture/m08-runtime-api.md), confirmed against the
merged code and tests at integration (deviations are Implementation notes in the contract, the
integration ones in §22.6). Deferred parts follow contract §23.

| Feature | Status                                                                                                                                                                                                                       |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EDT-01  | Implemented (F1 DOM listener, the editor chunk loaded on first open, Edit Mode holds Ticks; `game.editor`)                                                                                                                   |
| EDT-02  | Implemented (Test Runs with Pause, Step, time scale and "play from here"; Stop restores the Edit State, checked with `equalWorldDumps`)                                                                                      |
| EDT-03  | Implemented (click, Shift/Ctrl click, box select, select by name or Component, selection outline)                                                                                                                            |
| EDT-04  | Implemented (SVG Gizmos for move, rotate, scale; world/local; 0.25 m, 15°, 0.1 snapping; 2.5D axis lock by Perspective)                                                                                                      |
| EDT-05  | Implemented (tree with Prefab instances, rename, reorder, reparent, duplicate, delete, search; virtualised)                                                                                                                  |
| EDT-06  | Implemented (every `FieldDef` kind has a widget; Add/Remove Component with Behaviors first; custom field editors)                                                                                                            |
| EDT-07  | Implemented (browse, search, filter, thumbnails, drag into the view, upload by drop, the server's uploads manifest, Find usages)                                                                                             |
| EDT-08  | Partial (create from selection, edit in isolation, variants, apply/revert per instance from the palette; per-field apply/revert and the hierarchy menu not built; removing base entities in a variant deferred, M04 TAE7406) |
| EDT-12  | Implemented (Editor Commands by Stable ID, gestures, unlimited history that survives saves, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y)                                                                                                  |
| EDT-13  | Partial (Levels, Prefabs and Style Presets with If-Match, diff, three-way merge or overwrite, Drafts; Recipes with M11)                                                                                                      |
| EDT-14  | Implemented (`"dev"`, `"ship"`, `false`; build opt-in `toyartVite({ editor: true })`; `editor`/`admin` role; TAE9601, TAE9611)                                                                                               |
| EDT-15  | Implemented (View Override: fly, pan, dolly, orbit, focus; orthographic Top, Side, Front; 2.5D-aware defaults)                                                                                                               |
| EDT-16  | Implemented (Preset Blend and overrides live, side-by-side compare, save as a `data.style-<name>` Style Preset document)                                                                                                     |
| EDT-17  | Implemented (collider display while Ticks are held, layer dropdown, Trigger checkbox, collider size handles)                                                                                                                 |
| EDT-18  | Implemented (Ctrl+K palette with fuzzy search and recent commands; editor Actions with modifier bindings, rebindable)                                                                                                        |
| EDT-19  | Implemented (`defineEditorExtension`: panels, field editors, Gizmos, tools, palette commands; lazy loaders in the Project Definition)                                                                                        |
| EDT-22  | Partial (missing Assets, invalid data, missing Stable ID references, default spawn point, spawn points against bounds and kill plane, hot-reload removals; path reachability later)                                          |
| EDT-24  | Implemented (Levels panel: open, new, duplicate, rename, delete; new-Level dialog; Level settings panel; Level format v3)                                                                                                    |
| EDT-25  | Partial (layers L0–L6: active depth, lock, hide, parallax preview; image Paper Cutouts deferred with REN-14)                                                                                                                 |
| EDT-26  | Implemented (Project Definition HMR, `Simulation.hotReplace`, added fields get defaults, removed fields reported as TAE9607)                                                                                                 |
| PERF-09 | Implemented (no editor code in a production build without the opt-in, checked by `check:bundle`; decoders, Rapier and dev panels were already lazy)                                                                          |
| REN-25  | Partial (CPU ray picking `pick`, `pickRect`, `screenRay`, usable by gameplay; GPU-id picking not built)                                                                                                                      |

Other features this milestone touches: DIST-02 (no prebuilt editor bundle; the editor ships as TS
source, ADR 0065) and AST-08 (thumbnails are rendered at run time by the asset browser, not by
the import tool).

## Dependencies

M06 (asset and project storage, roles), M02 (physics editing, cameras), M05 (overlay, Binding
Contexts), M04 (Levels, Prefabs, schemas). M07 lets the editor be verified inside a real Game.

## Verification record

Local runs at the final state after review fixes (Windows 11, Deno 2.9.5, .NET SDK 11.0.100,
Playwright Chromium with SwiftShader); the CI record follows the table.

| Command                                          | Result                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deno task format`, `fmt:check`, `lint`, `check` | Pass                                                                                                                                                                                                                                                                                                                                                                        |
| `deno task test`                                 | 3,185 passed, 0 failed, 34 ignored (the allocation gates, run by `test:alloc`), 2 min 17 s; template client 2 passed                                                                                                                                                                                                                                                        |
| `deno task test:alloc`                           | 33 passed                                                                                                                                                                                                                                                                                                                                                                   |
| `deno task codegen:check`, `assets:check`        | Pass (every Level of the repo is format v3)                                                                                                                                                                                                                                                                                                                                 |
| `deno task build`, `deno task check:bundle`      | Pass: no editor marker, chunk or flag in either plain build; eager chunks 287.6 kB (sandbox) and 277.2 kB (demo) gzip, −36 kB since M05                                                                                                                                                                                                                                     |
| `TOYART_E2E=1 deno task e2e`                     | 19 passed, 1 ignored (WebGPU); `editor.e2e.ts` 13 s, `editor_dev.e2e.ts` 10 s, `editor_server.e2e.ts` 59 s (integration run). Final run: the demo test timed out once (see Open issues), then the full e2e passed                                                                                                                                                           |
| `TOYART_E2E=1 deno task verify`                  | Pass (C#: format check, Release build, 413 tests)                                                                                                                                                                                                                                                                                                                           |
| `dotnet pack -c Release -o artifacts/packages`   | Pass (`ToyArtEngine.Client` 1.8 MB with the editor source)                                                                                                                                                                                                                                                                                                                  |
| `deno task template:smoke --mode run`            | Pass in 42 s, F1 entered and left Edit Mode in the generated Game                                                                                                                                                                                                                                                                                                           |
| `deno task template:smoke --mode aot`            | Not run locally (no Visual Studio C++ tools); passed in the CI `template-aot` job                                                                                                                                                                                                                                                                                           |
| `pick_bench.ts` (500 Entities)                   | 39 µs per pick (budget 2 ms)                                                                                                                                                                                                                                                                                                                                                |
| Browser check                                    | The e2e files drive the editor in Chromium: F1, Test Runs, gizmo drags, box select, inspector, palette, save, conflict, New Level, upload. By hand: sandbox (`level.assets-demo` on Vite) and demo in Edit Mode, gizmos, Top view, palette, Test Run; no console errors beyond the Level's intended missing Asset. Found and fixed: collider handles lagged one view change |

### Exit criteria and their tests

| Exit criterion                                                         | Tests                                                                                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No editor code in the initial bundle; F1 loads the chunk               | `check:bundle` (`check_production_bundle_test.ts`); `editor.e2e.ts` step 1 (no editor chunk before F1, a new JS chunk after)                            |
| Edit Mode stops Ticks; Play resumes; stopping restores exactly         | `editor.e2e.ts` steps 1–2 (Tick held, dump equal after a Test Run); `test_run_test.ts`; `session_loader_test.ts`                                        |
| 100 edits then 100 undos give the start World; a drag is one undo step | `undo_fuzz_test.ts` (3 seeds × 100 commands, `equalWorldDumps`); `gizmo_drag_test.ts`; `editor.e2e.ts` step 4                                           |
| Box-select two props, move 2 m snapped, save, reload; JSON changed     | `editor_server.e2e.ts` step 1                                                                                                                           |
| A stale revision shows a diff and offers merge or overwrite            | `editor_server.e2e.ts` step 2 (dialog names the crate, Overwrite saves); `save_conflict_test.ts`, `conflict_test.ts`                                    |
| No editor without the opt-in; with it, Edit Mode needs the role        | `check:bundle`; `editor_policy_test.ts`, `editor_control_test.ts` (TAE9601 without the role, TAE9611 without the opt-in)                                |
| A Behavior edit re-registers without losing unsaved Level edits        | `editor_dev.e2e.ts`; `project_hot_reload_test.ts` (real Simulation); `hot_replace_test.ts` (core)                                                       |
| The inspector renders every built-in Component without custom code     | `inspector_model_test.ts` (every authored engine Component), `apps/sandbox/src/editor_inspector_test.ts` (the sandbox registry), `editor.e2e.ts` step 5 |

CI record (PR #16, ubuntu-latest): every job passed in at most 5 min 29 s (`Deno (TypeScript)`).
The first run had the editor e2e shard at 9 min 25 s, with `editor_server.e2e.ts` alone about
6.5 min, so it was split: `editor` (`editor.e2e.ts`, `editor_dev.e2e.ts`) 2 min 19 s and
`editor-server` 5 min 20 s. Game template 1 min 51 s, template Native AOT 1 min 30 s. The first
run also found an order-dependent assertion in `ref_counts_test.ts` (two concurrent mesh loads
finished in the other order on Linux), fixed in the test.

## Open issues

- **The Game server's default CSP blocks KTX2 textures.** three's Basis transcoder (an Emscripten
  embind build in the KTX2Loader worker) creates functions with `new Function`, which
  `script-src 'self' 'wasm-unsafe-eval'` forbids, so a Level with KTX2 textures served by the Game
  server (DevHost or a shipped Game) reports a page error. Pre-existing since M06, found by
  `editor_server.e2e.ts` (the first e2e that loads `level.assets-demo` through the DevHost), which
  relaxes the CSP for its own run. With `deno task dev` the load of `level.assets-demo` hangs at
  94% instead of failing. Decided: no `'unsafe-eval'`; a follow-up PR after M08 ships a
  transcoder build without dynamic code and drops the e2e workaround.
- Orthographic views: the edge ink and AO stages reconstruct depth as for a perspective camera
  (approximate), so Top, Side and Front views look washed out; lights and the shadow fit follow the
  game camera while a View Override is set.
- The Game's HUD stays visible in Edit Mode (the demo's controls hint shows under the editor).
- The demo e2e (`apps/demo/e2e/demo.e2e.ts`) can time out locally waiting for the pause menu
  after Escape (once in this milestone's full runs; also seen in M07). It passed on CI and in
  every rerun; the cause is not found yet.
- The docks cover part of the canvas, so the first Edit Mode view can show the Selection under a
  dock; F frames it at the canvas centre, which the default dock sizes leave free.
- F frames positions grown by 1 m (render has no bounds seam for the editor).
- Apply and revert of Prefab overrides are palette commands on the selected instance only
  (`editor.applyOverrides`, `editor.revertOverrides`); per-field apply/revert in the inspector
  and an instance entry in a hierarchy context menu (contract §11) are not built yet.
- Prefab variant saves write patches for single-segment base paths only; edits below a nested
  instance of the base are not saved.
- The uploads manifest marks KTX2 uploads as `ktx2-uastc` and every texture as sRGB; a linear
  KTX2 upload fails render's colour-space check (TAE7003).
- Undo of a despawn does not restore references held by Entities without a Stable ID (those are
  not editable, E6).
- Style overrides are edited as a JSON list; manifest textures (not uploads) show a type glyph in
  the asset browser instead of the image.
- Behaviors that set up state in their own spawn hooks still run when the Edit State loads; that
  state is saved only where it touches authored keys (documented in `docs/editor.md`).
- Hot replace swaps System functions: state held in closures is lost, state in Resources survives.
- Games still cannot run `deno task assets:import`; uploads through the editor and the uploads
  manifest cover textures and meshes until the import tools reach Games (contract §23).

## Risks / open questions

Resolved by the contract and its ADRs:

- What Edit Mode edits and how a Test Run restores: the authored Level as the Edit State, a dump
  restored exactly ([ADR 0063](../adr/0063-edit-mode-edits-the-authored-level.md)).
- three.js `TransformControls` with `WebGPURenderer`: not used; Gizmos are screen-space SVG and the
  editor camera is a render View Override
  ([ADR 0064](../adr/0064-screen-space-gizmos-and-a-render-view-override.md)).
- Prebuilt editor bundle vs source: source behind a build-time opt-in
  ([ADR 0065](../adr/0065-editor-ships-as-ts-source-behind-a-build-opt-in.md)).
- Undo history vs server saves: undo stays local; saving does not clear history; conflicts merge
  on the client ([ADR 0066](../adr/0066-editor-saves-with-client-side-merge-and-drafts.md)).
- Editor and game UI share one page: editor CSS is scoped to `[data-toyart-editor]` in its own
  Overlay layer, and the `editor` Binding Context is on top while editing.

Still open:

- Scope creep: anything not listed here waits for M11-M13 or the Should list (contract §23).

## Related ADRs

[0022](../adr/0022-in-place-lazy-loaded-editor.md), [0012](../adr/0012-html-css-ui-with-preact-editor.md),
[0006](../adr/0006-code-first-authoring-with-json-assets.md),
[0063](../adr/0063-edit-mode-edits-the-authored-level.md),
[0064](../adr/0064-screen-space-gizmos-and-a-render-view-override.md),
[0065](../adr/0065-editor-ships-as-ts-source-behind-a-build-opt-in.md),
[0066](../adr/0066-editor-saves-with-client-side-merge-and-drafts.md)
