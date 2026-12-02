# Stream F notes (editor)

- Implementation note (F): the Generation section lives in `packages/editor/src/generation/`:
  `level_recipe_setting.ts` (the setting type and comparisons), `critical_catalog.ts` (fetch and
  parse), `generation_rows.ts` (row model), `generation_edits.ts` (edits and the command),
  `preview_throttle.ts`, `critical_preview.ts` (the follower), `critical_preview_wiring.ts` (one
  follower per session), `level_recipe_problems.ts` and `generation_section.tsx`. The panel mounts
  it in `levels/level_settings_panel.tsx`.
- Implementation note (F): Level format v4 (stream D) was not on the branch, and `LevelSettings.recipe`
  is still typed `string | null`. The editor therefore declares a structural twin,
  `LevelRecipeSetting` in `generation/level_recipe_setting.ts` (exported from `@toyart/editor` with
  `CriticalPreviewResult`). It reads `settings.recipe` with `recipeSettingOf` and writes it through
  `recipeSettingsPatch`, which casts the patch to `Partial<LevelSettings>`. Once D lands,
  integration can make the editor's type an alias of `@toyart/world`'s `LevelRecipeSetting` and
  drop the cast.
- Implementation note (F): choosing "None" removes `settings.recipe` (`undefined` in the patch)
  instead of writing `null`. A Level without a Recipe then stays byte-identical to its pre-M12
  form. The follower treats absent and null as the same setting.
- Implementation note (F): the host seam is the optional member `criticalPreview?(setting)` on
  `EditorHost` (`host.ts`) and `EditorHostLike` (`save/seams.ts`). It is optional so that test hosts
  and hosts without a Room keep type-checking. Without it the section previews nothing.
- Implementation note (F): the engine side is in `packages/engine/src/editor/editor_host.ts`, outside
  stream F's folder. `EngineEditorHost` gains `criticalPreview`, wired to `game.critical.preview`.
  `game.critical` (stream E) was not on the branch, so the wiring reads it through a local
  structural type (`CriticalPreviewSource`), and `EditorLevelRecipeSetting` /
  `EditorCriticalPreviewResult` mirror the §5.1/§13.5 types. After integration this collapses to
  `criticalPreview: (setting) => game.critical.preview(setting)`. Until E lands the call throws a
  `TypeError`; the editor catches it and shows the preview as failed. `editor_host_test.ts` has a
  forwarding test.
- Implementation note (F): every source of change goes through one follower per editor session.
  This covers panel edits, Undo, Redo and Revert. The follower is a `@preact/signals` effect on the
  working settings and on `session.base`, created when the Generation section is first shown.
  - It compares a "critical key": name, seed, and the overrides whose step is not cosmetic. A
    change of only cosmetic overrides sends nothing.
  - A return to the document's setting while a preview is active sends `criticalPreview(null)`.
  - When `session.base` changes to equal the working setting (a Save, or another Level loaded), the
    preview ends without a call, because the server ends it on the new revision.
- Implementation note (F): every preview call is throttled to one per 100 ms (leading call plus a
  trailing call with the latest value), whether or not a slider is being dragged. During a drag
  that gives exactly the rule of §14; outside a drag, calls are rarer than 100 ms anyway.
- Implementation note (F): the catalog is fetched with `host.net.http.request("GET",
  "/api/critical-generators")` once per Editor Host (WeakMap), on the first render of the section.
  - A `default` sent as JSON text (`"4"`) is parsed. Other values are kept as they are.
  - The catalog is unavailable, with TAE9612 (logged once per host and shown in the section), when
    there is no Game server (`net` null or `gameServerUnavailable`), no signed-in Account, a failed
    request or a malformed answer.
  - Without the catalog, critical rows are built read-only from the step's params and the Level's
    overrides. A Generator the catalog does not list gets the same read-only rows and a note.
- Implementation note (F): cosmetic rows reuse the M11 override rows. A new export,
  `stepOverrideRows(fields, stepParams, stepId, overrides)` in `recipes/override_rows.ts` (which
  `overrideGroups` now calls), builds them. Placed-Recipe groups are not shown, because their keys
  (`<recipeName>.<param>`) do not match the §5.1 override key pattern.
- Implementation note (F): the Problems panel checks are `levelRecipeProblems` (TAE7918 error,
  TAE7919 warning), called from `problems/problems.ts` `collectProblems`. `procgenErrors` is not
  exported from `@toyart/procgen`, so the messages are written in the editor with the same codes
  and wording as the procgen templates. Overrides of critical steps are only checked for their step
  id; the server checks their params (TAE8944).
- Implementation note (F): picking a different Recipe drops the overrides, because their keys name
  the old Recipe's steps, and keeps the seed. The first Recipe picked from None gets a random seed.
  A seed outside 0..4294967295 or a non-integer seed is ignored. Number rows are clamped to the
  row's min and max, and integer rows are rounded.
