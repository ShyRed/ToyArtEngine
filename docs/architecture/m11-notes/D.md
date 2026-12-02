# M11 stream D (Editor): deviations and notes

Stream D implements §13 (EDT-09, ADR 0080): the Kit brush, Recipe drops, the overrides field editor
and the bake command, plus `apps/sandbox/e2e/procgen_paint.e2e.ts`.

## Deviations from the contract

- **`EditorTool` gained three optional members** (`define_extension.ts`): `capturesAltDrag`
  (Alt + left drag goes to the tool instead of orbiting the camera), `onKeyDown(event, context)`
  (keys while the tool is active; true takes the key before any shortcut) and `overlay(context)`
  (SVG drawn in the gizmo layer while the tool is active). Reason: §13.1 asks for Alt to erase, `R`
  to rotate (bound to the Scale tool by M08) and `[`/`]` for the layer while the brush is active,
  and a hover preview drawn like the gizmos; M08's `EditorTool` had no way to do any of it. New
  type `EditorKeyEvent`, exported from `mod.ts`.
- **`FieldEditor.render` props gained optional `uid` and `data`** (the inspected Entity's Stable
  ID and Component data). Reason: the overrides editor needs the Recipe name and seed of the
  `recipe` Component and the Stable ID to write `overrides["<key>"]` through `setFieldCommand`;
  M08's props held only the field's value. The inspector's `CustomField` passes both.
- **Built-in tools and field editors**: `BuiltInContributions` (`extension_registry.ts`) gained
  optional `tools` and `fieldEditors`; the session registers `PROCGEN_TOOLS`,
  `PROCGEN_FIELD_EDITORS`, `PROCGEN_PANELS` and `PROCGEN_COMMANDS` from
  `src/procgen_contributions.ts`. `kitPieces` joins `BUILT_IN_PANEL_NAMES`; extensions reusing
  `kitBrush`, `kitPieces` or `recipe.overrides` fail with TAE9604.
- **Test hook**: `__toyart.editor.kitBrush()` returns `{ kit, mode, layer, plane, lastCells,
  hover }`; `hover` (the hovered cell, or null) is extra, so e2e tests can map screen points to
  cells. `lastCells` are the cells the last stroke painted or erased, sorted by (y, z, x). The
  engine's `EditorAutomation`, `EditorSessionTestHooks` and the new `KitBrushTestState` type
  (exported from `@toyart/engine`) carry it (`automation_editor.ts`, `editor/editor_loader.ts`,
  the fake hooks in `editor_control_test.ts`).
- **Grid frame**: the brush honours a grid Entity's translation but not its rotation or scale (the
  brush creates grids unrotated at scale 1 at the origin, or at the layer depth).
- **New grid's cell size and layer height**: `cellSize` is the Kit Set's resolved `cellSize` param
  (1 when it does not resolve), `layerHeight` the `kitGrid` default 0.5 m, `seed` 0.
- **Overrides of step Recipes**: a step param written as a `[min, max]` range shows its midpoint
  (the sampled value depends on the step seed); placed Recipes show values resolved with the
  Entity's seed (each placed variant is generated with its own seed). Tunable params are the
  number, integer, boolean, enum and string fields (the override variant's kinds).
- **Recipe rows**: besides the manifest's `recipe` group (now draggable), the asset panel shows
  "Project Recipes" and "Engine Recipes" groups from the `recipes` Resource with their tags,
  filtered by the search text. A dropped Recipe Asset row is resolved to its Recipe name through
  the library (the document's envelope `id`).
- **Bake**: runs inline on the main thread (one mesh; `resolveRecipe` + `generators.run`, the same
  input `regenerate` uses), so `verifyBake` regenerates it identically. Generators whose output is
  not `mesh` are refused like step Recipes.

## Files outside the stream's list (minimal edits)

- `packages/editor/src/extensions/define_extension.ts`, `extension_registry.ts`,
  `session/editor_session.ts`, `session/test_hooks.ts`, `shell/keyboard_input.ts`,
  `shell/viewport_input.ts`, `gizmos/gizmo_view.tsx`, `inspector/field_widgets.tsx`,
  `assets_panel/assets_panel.tsx`, `assets_panel/asset_row.tsx`, `mod.ts`, `README.md`: the
  registration and seams above.
- `packages/engine/mod.ts`, `src/automation_editor.ts`, `src/editor/editor_loader.ts`,
  `src/editor/editor_control_test.ts`: the `kitBrush()` test hook.
- `packages/engine/src/layering_test.ts` is unchanged: it checks only the engine's static graph
  and the middle packages; the editor is reached only through the dynamic import, and
  `editor_layering_test.ts` (no engine, no three.js) still passes with the new procgen edge.
  `editorInfo.dependsOn` lists `@toyart/procgen`.

## Known issue found while running the e2e test

- `deno task build` of the sandbox fails on this branch before any stream D change: Vite bundles
  the Generation Pool's worker (`new Worker(new URL(...))` in `default_worker_factory.ts`) without
  the app's plugins, so `@toyart/core` does not resolve inside the worker bundle. A local
  `worker: { format: "es", plugins: () => toyartVite() }` in `apps/sandbox/vite.config.ts` made
  the build pass for the run of `procgen_paint.e2e.ts`; that edit is not committed (the Vite and
  app wiring belongs to streams C2 and E).
- With that local edit `TOYART_E2E=1 TOYART_E2E_ONLY=procgen_paint deno task e2e` passed locally
  (about 3 minutes in SwiftShader: the stroke is ~440 real pointer moves, each one merged command).
- `procgen_paint.e2e.ts` matches the `procgen` prefix, so it runs in the planned `procgen` CI shard
  once that shard exists (§16), and in `rest` until then.
