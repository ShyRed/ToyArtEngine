# @toyart/editor

The in-game editor (Edit Mode), built with Preact and `@preact/signals`. The engine loads it with a
dynamic `import()` on the first F1 and runs it inside the Game page, on the same World the Game
runs. User guide: [docs/editor.md](../../docs/editor.md). Binding contract:
[M08 runtime API](../../docs/architecture/m08-runtime-api.md).

Status: M08 "Editor v1", with the M22 Studio polish
([M22 runtime API](../../docs/architecture/m22-runtime-api.md) §6.2, §7–§12).

## What it does

- **Edit State and Test Runs** (EDT-01, EDT-02): entering Edit Mode reloads the current Level from
  its authored document with the Level Script not run and holds Ticks. F1 or Play starts a Test
  Run; stopping it restores the Edit State exactly (`equalWorldDumps`). Pause, Step, time scale
  and "play from here" work during a Test Run.
- **Editor Commands and undo** (EDT-12): every change is an `EditorCommand` on Entities addressed
  by Stable ID; a gesture (one gizmo or slider drag) is one undo step; history survives saves.
- **Selection, Gizmos and camera** (EDT-03, EDT-04, EDT-15): click and box picking through
  render's `pick`/`pickRect`, the selection outline, screen-space SVG Gizmos with snapping
  (0.25 m, 15°, 0.1) and the 2.5D axis lock of the Level's Perspective, and a fly/orbit camera
  with orthographic Top, Side and Front views drawn through render's View Override.
- **Panels**: hierarchy (EDT-05), the schema-driven inspector (EDT-06), assets with upload and
  thumbnails (EDT-07), Prefab editing (EDT-08), saving with conflict merge and Drafts (EDT-13),
  Style (EDT-16), physics (EDT-17), problems (EDT-22), Level management and settings (EDT-24),
  side-scroller layers (EDT-25).
- **Command palette and shortcuts** (EDT-18): Ctrl+K, and the `editor` Binding Context's
  rebindable Actions.
- **Editor Extensions** (EDT-19): Games add panels, field editors, Gizmos, tools and palette
  commands with `defineEditorExtension`.
- **Hot reload reports** (EDT-26): fields removed by a Behavior hot reload appear as TAE9607
  problems.
- **Procedural content** (EDT-09, M11 §13): the Kit brush (B) and the "Kit Pieces" panel paint
  `kitGrid` cells, one undo step per stroke; Recipes and the shipped Generator Presets drag from
  the asset browser into the view as `recipe` Entities; the `recipe.overrides` field editor tunes
  params; "Bake Recipe to GLB" uploads a baked mesh. Imports `@toyart/procgen` for this.
- **Open Worlds** (EDT-10, EDT-21, M13 §16): the Terrain brush tool (`T`; raise, lower, smooth,
  flatten, paint; at most 10 applications per second, no undo: strokes are Game World edits) and
  the World Map dock panel (Chunk states, Edit Layer op counts, teleport, the server's Chunk list
  and Generator upgrades for Project editors). Both go through the seam
  `EditorHost.openWorld?: EditorOpenWorldSeam`, which the engine implements; TAE9613 and TAE9614
  explain when they are unavailable. Guide: [docs/editor.md](../../docs/editor.md#open-worlds).
- **Grass painting** (REN-38, M21 §12.4): the Kit brush's third mode (`KitBrushMode` `"grass"`)
  and the Terrain brush's `grass` toggle paint or erase (Alt) a `grassField`'s density grid with
  a radius (0.25–16 m) and strength (0.05–1); a stroke is one undo step of mergeable
  `paintGrassCommand`s, saved with the Level. Without a field under the brush the first stroke
  asks `editor.grass.createField` and adds an empty field covering the brush area in the same
  undo step. Code in `src/grass_brush/`; the density helpers come from `@toyart/procgen` (the
  editor never loads a render module). No new public API. Guide:
  [docs/editor.md](../../docs/editor.md#grass).
- **Studio Theme and workspace** (M22 §6.2, §7): the root carries `data-toyart-studio` (dark,
  light or system, `editorToggleTheme`); `src/css/` reads Design Tokens only. Docks hold Tab Groups
  that drag, split, resize and collapse; the built-in Workspace Layouts `level`, `terrain` and
  `debug` (Ctrl+1/2/3, `editorWorkspace.<name>`, `editorWorkspaceReset`) and a Game's
  `EditorExtension.workspaceLayouts` (TAE9616 when invalid) are stored per Project as the
  Workspace State document (`toyart.<project>.editor.workspace`, TAE9615 when unreadable; the
  M08 layout key migrates once).
- **Toolbars and status bar** (M22 §8): icon buttons with delayed tooltips that show bindings, a
  viewport toolbar (tools, space, snap scale, views, Quality and Style previews) and a status bar
  fed by `EditorHost.status`.
- **Inspector v2** (M22 §9): several Entities at once with mixed values, label scrubbing (Shift
  ×10, Alt ×0.1) as one undo step, axis colours, a Palette Slot popover, per-field reset, field
  search and collapsible sections.
- **Asset grid** (M22 §10): grid or list, tile size, type chips and tags; thumbnails of meshes,
  Prefabs and Recipes cached through `EditorHost.thumbnailCache`.
- **History panel** (M22 §11): human command labels (`commands/command_labels.ts`), a jump to any
  row (`CommandStack.entries`, `position`, `undoLabel`, `redoLabel`, `jumpTo`; one call is one
  history move), undo and redo tooltips.
- **Tool panels** (M22 §12.1): `EditorHost.toolPanels` dock as panels with "Open …" palette
  commands; F2, F3, Backquote and Shift+F2 toggle them in Edit Mode (bound before the editor
  Actions, so F2 opens the Dev Tools rather than renaming while tool panels exist).
- **Extension panels** (M22 §2.2): `EditorPanel.icon` (an `IconName`, checked at compile time) and
  `minSize`; build them from `Icon`, `IconButton` and the `tae-*` classes on Design Tokens
  ([docs/ui-design.md](../../docs/ui-design.md)).

## Public API (`mod.ts`)

| Export                                                                                                                                                                                                                           | What it is                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `startEditor(host)`, `EditorHost`, `EditorSession`, `TestRunControl`                                                                                                                                                             | Called once by the engine; the session is reused by later toggles (§3.4, §4)                    |
| `EditorCommand`, `CommandStack`, `setFieldCommand`, `setComponentCommand`, `spawnEntitiesCommand`, `despawnEntitiesCommand`, `reparentCommand`, `renameCommand`, `reorderCommand`, `setLevelSettingsCommand`, `compositeCommand` | Undoable changes; extensions use the same factories (§5)                                        |
| `Selection`                                                                                                                                                                                                                      | Selected Stable IDs, last one primary (§6.2)                                                    |
| `snap`, `axisDragDistance`, `planeDragDelta`, `ringDragAngle`, `gizmoAxesFor`, `GizmoAxes`, `Axis`                                                                                                                               | Gizmo math, pure and tested (§7)                                                                |
| `inspectorModel`, `FieldWidget`, `NamedWidget`                                                                                                                                                                                   | The inspector's widgets for a Component's authored fields (§10.1)                               |
| `defineEditorExtension`, `EditorExtension`, `EditorContext`, `EditorPanel`, `FieldEditor`, `EditorGizmo`, `EditorTool`, `EditorPointerEvent`, `EditorKeyEvent`, `PaletteCommand`, `FieldEditorRegistry`                          | Editor Extensions (§10.2; M11 adds tool keys, overlays and Alt drags)                           |
| `setKitCellsCommand`, `KitCell`, `KitBrushMode`, `KitBrushTestState`                                                                                                                                                             | The Kit brush (M11 §13.1): one mergeable cell edit of a `kitGrid`, so a stroke is one undo step |
| `Icon`, `IconButton`, `WorkspaceLayout`, `WorkspaceState`, `BUILT_IN_WORKSPACE_LAYOUTS`, `HistoryEntry`, `EditorStatusSource`, `HostToolPanel`, `EditorThumbnailCache`                                                           | M22 Studio parts and host seams (M22 §2.2)                                                      |
| `collectProblems`, `EditorProblem`                                                                                                                                                                                               | The Problems panel's checks (§17)                                                               |
| `editorErrors`                                                                                                                                                                                                                   | Error catalog TAE96xx ([docs/errors.md](../../docs/errors.md#tae9601))                          |

Section numbers refer to the M08 runtime API contract.

## Example: an Editor Extension

```tsx
// client/editor_ext.tsx, listed in the Project Definition:
// defineProject({ ..., editor: { extensions: [() => import("./editor_ext.tsx")] } })
import { defineEditorExtension, setFieldCommand } from "@toyart/editor";

export default defineEditorExtension({
  name: "marbleTools",
  commands: [{
    id: "marbleTools.raiseSelection",
    title: "Raise selection by 1 m",
    run({ host, session }) {
      const { world } = host;
      for (const uid of session.selection.uids.value) {
        const id = world.resource("stableIds").get(uid);
        const y = id === undefined ? 0 : world.get(id)?.transform?.position.y ?? 0;
        session.commands.run(setFieldCommand(uid, "transform", "position.y", y + 1));
      }
    },
  }],
  panels: [{
    name: "marbleStats",
    title: "Marbles",
    dock: "right",
    render: ({ session }) => <p>{session.selection.uids.value.length} selected</p>,
  }],
});
```

## Layout

| Folder                                                                   | Stream | Content                                                         |
| ------------------------------------------------------------------------ | ------ | --------------------------------------------------------------- |
| `src/host.ts`, `src/session/`                                            | B1     | Editor Host types, the session, modes, Test Runs, play controls |
| `src/commands/`, `src/selection/`, `src/gizmos/`, `src/camera/`          | B1     | Commands and undo, Selection, Gizmos, editor camera             |
| `src/hierarchy/`, `src/inspector/`, `src/extensions/`                    | B1     | Hierarchy and inspector panels, Editor Extensions               |
| `src/shortcuts/`, `src/palette/`, `src/shell/`, `src/css/`               | B1     | Shortcuts, command palette, toolbar and docks, scoped CSS       |
| `src/save/`, `src/levels/`, `src/assets_panel/`, `src/prefab_editing/`   | B2     | Saving, conflicts, Drafts, Levels, assets, Prefabs              |
| `src/style_panel/`, `src/physics_panel/`, `src/layers/`, `src/problems/` | B2     | Style, physics, side-scroller layers, problems                  |
| `src/workspace/`, `src/ui/`, `src/history/`, `src/tools/`                | M22    | Workspace model and store, Studio primitives, History, tools    |

## Must NOT

- Import `@toyart/engine` or any `three` module (E7; the engine's layering test fails). Render is
  reached only through the seams on `host.renderer`.
- Be imported statically by `@toyart/engine` or Game code: the engine loads it through one dynamic
  `import()` behind a build-time literal, so a production build without the opt-in contains no
  editor code (E1).
- Keep its own copy of the World, or address Entities by EntityId: commands, Selection, Drafts and
  extensions use Stable IDs (E6).
- Run anything inside a Tick or change a System's behaviour in Play Mode (E10).
- Save anything but the Edit State (E3); write files directly (saves go through the Game server,
  E9).
- Style anything outside `[data-toyart-editor]` or change Game UI nodes (E8).

## Dependencies

`@toyart/core`, `@toyart/render` (types and seams), `@toyart/input`, `@toyart/assets`,
`@toyart/world`, `@toyart/net`, `@toyart/ui` (with `@toyart/ui/preact`), `@toyart/style`,
`@toyart/physics` (types). npm: `preact`, `@preact/signals`.

## Tests

`deno test packages/editor` runs one `*_test.ts` per module with logic (commands and the undo
fuzz test, selection, gizmo math, camera math, inspector model, palette ranking, problems, Drafts,
save flow, layers, Prefab flows; since M22 the workspace model, store and migrations, command
labels, history jumps, mixed values, scrubbing and the thumbnail cache) without a DOM. The panels are covered by the browser tests
`apps/sandbox/e2e/editor.e2e.ts`, `editor_server.e2e.ts` and `editor_dev.e2e.ts`.
