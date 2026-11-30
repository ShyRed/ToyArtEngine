# M08 Editor v1

**Status:** in progress · **Depends on:** [M02](m02-physics-and-controllers.md), [M06](m06-server-foundations.md) · **Features:** 22 · [Roadmap](README.md)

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
  `editor_server.e2e.ts` and `editor_dev.e2e.ts` in a new CI shard `editor`, `check:bundle`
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

From the [M08 runtime API contract](../architecture/m08-runtime-api.md). **Draft:** the statuses
below are the contract's planned scope and are confirmed against the merged code and tests at
integration (deviations are Implementation notes in the contract). Deferred parts follow contract
§23.

| Feature | Status                                                                                                                                                                                       |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EDT-01  | Planned: implemented (F1 DOM listener, the editor chunk loaded on first open, Edit Mode holds Ticks; `game.editor`)                                                                          |
| EDT-02  | Planned: implemented (Test Runs with Pause, Step, time scale and "play from here"; Stop restores the Edit State, checked with `equalWorldDumps`)                                             |
| EDT-03  | Planned: implemented (click, Shift/Ctrl click, box select, select by name or Component, selection outline)                                                                                   |
| EDT-04  | Planned: implemented (SVG Gizmos for move, rotate, scale; world/local; 0.25 m, 15°, 0.1 snapping; 2.5D axis lock by Perspective)                                                             |
| EDT-05  | Planned: implemented (tree with Prefab instances, rename, reorder, reparent, duplicate, delete, search; virtualised)                                                                         |
| EDT-06  | Planned: implemented (every `FieldDef` kind has a widget; Add/Remove Component with Behaviors first; custom field editors)                                                                   |
| EDT-07  | Planned: implemented (browse, search, filter, thumbnails, drag into the view, upload by drop, the server's uploads manifest, Find usages)                                                    |
| EDT-08  | Planned: partial (create from selection, edit in isolation, apply/revert overrides, variants; removing base entities in a variant deferred, M04 TAE7406)                                     |
| EDT-12  | Planned: implemented (Editor Commands by Stable ID, gestures, unlimited history that survives saves, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y)                                                         |
| EDT-13  | Planned: partial (Levels, Prefabs and Style Presets with If-Match, diff, three-way merge or overwrite, Drafts; Recipes with M11)                                                             |
| EDT-14  | Planned: implemented (`"dev"`, `"ship"`, `false`; build opt-in `toyartVite({ editor: true })`; `editor`/`admin` role; TAE9601, TAE9611)                                                      |
| EDT-15  | Planned: implemented (View Override: fly, pan, dolly, orbit, focus; orthographic Top, Side, Front; 2.5D-aware defaults)                                                                      |
| EDT-16  | Planned: implemented (Preset Blend and overrides live, side-by-side compare, save as a `data.style-<name>` Style Preset document)                                                            |
| EDT-17  | Planned: implemented (collider display while Ticks are held, layer dropdown, Trigger checkbox, collider size handles)                                                                        |
| EDT-18  | Planned: implemented (Ctrl+K palette with fuzzy search and recent commands; editor Actions with modifier bindings, rebindable)                                                               |
| EDT-19  | Planned: implemented (`defineEditorExtension`: panels, field editors, Gizmos, tools, palette commands; lazy loaders in the Project Definition)                                               |
| EDT-22  | Planned: partial (missing Assets, invalid data, missing Stable ID references, default spawn point, spawn points against bounds and kill plane, hot-reload removals; path reachability later) |
| EDT-24  | Planned: implemented (Levels panel: open, new, duplicate, rename, delete; new-Level dialog; Level settings panel; Level format v3)                                                           |
| EDT-25  | Planned: partial (layers L0–L6: active depth, lock, hide, parallax preview; image Paper Cutouts deferred with REN-14)                                                                        |
| EDT-26  | Planned: implemented (Project Definition HMR, `Registry.hotReplace`, added fields get defaults, removed fields reported as TAE9607)                                                          |
| PERF-09 | Planned: implemented (no editor code in a production build without the opt-in, checked by `check:bundle`; decoders, Rapier and dev panels were already lazy)                                 |
| REN-25  | Planned: partial (CPU ray picking `pick`, `pickRect`, `screenRay`, usable by gameplay; GPU-id picking not built)                                                                             |

Other features this milestone touches: DIST-02 (no prebuilt editor bundle; the editor ships as TS
source, ADR 0065) and AST-08 (thumbnails are rendered at run time by the asset browser, not by
the import tool).

## Dependencies

M06 (asset and project storage, roles), M02 (physics editing, cameras), M05 (overlay, Binding
Contexts), M04 (Levels, Prefabs, schemas). M07 lets the editor be verified inside a real Game.

## Verification record

To be filled in at integration (local runs on the integration branch, then the CI record).

| Command                                          | Result                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| `deno task format`, `fmt:check`, `lint`, `check` | _TBD_                                                                |
| `deno task test`                                 | _TBD_                                                                |
| `deno task test:alloc`                           | _TBD_                                                                |
| `deno task codegen:check`, `assets:check`        | _TBD_ (Level format v3 migration of the repo's Levels)               |
| `deno task build`, `deno task check:bundle`      | _TBD_ (no editor marker in any chunk; eager chunk sizes against M07) |
| `TOYART_E2E=1 deno task e2e`                     | _TBD_ (including the `editor` shard and its duration)                |
| `TOYART_E2E=1 deno task verify`                  | _TBD_                                                                |
| `dotnet pack -c Release -o artifacts/packages`   | _TBD_ (`ToyArtEngine.Client` size with the editor source)            |
| `deno task template:smoke --mode run`            | _TBD_ (F1 step in the generated Game)                                |
| `deno task template:smoke --mode aot`            | _TBD_ (CI `template-aot`)                                            |
| `pick_bench.ts` (500 Entities)                   | _TBD_ (budget 2 ms, `PICK_BUDGET_MS`)                                |
| Browser check                                    | _TBD_                                                                |
| Adversarial review                               | _TBD_                                                                |

## Open issues

- Picking with `Raycaster` against the `three/webgpu` derived objects (skinned meshes use the bind
  pose, outline hulls excluded) is to be confirmed by stream A1; the fallback is bounding-box
  picking with an Implementation note (contract §0.1, §22.5).
- Orthographic views through the Style post chain: outline thickness must stay screen-constant,
  depth of field is off.
- Behaviors that set up state in their own spawn hooks still run when the Edit State loads; that
  state is saved only where it touches authored keys (documented in `docs/editor.md`).
- Hot replace swaps System functions: state held in closures is lost, state in Resources survives.
- E2E time: the three editor e2e files must fit one 10-minute CI shard, or split into `editor`
  and `editor-server`.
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
