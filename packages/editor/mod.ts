/**
 * @toyart/editor: the in-game editor (M08, EDT-*), built with Preact + @preact/signals and loaded
 * lazily: the engine's F1 dynamically imports this module (never in a production build without
 * the opt-in) and calls {@link startEditor} with an Editor Host.
 *
 * - Edit Mode edits the **Edit State** (the current Level's authored document plus unsaved edits,
 *   Level Script not run, Ticks held); F1 or Play starts a **Test Run**, stopping restores it.
 * - Every change is an **Editor Command** on Entities addressed by Stable ID (exact undo/redo,
 *   one undo step per gesture).
 * - Selection, screen-space SVG gizmos with snapping and the 2.5D axis lock, the editor camera
 *   (a render View Override), the hierarchy, the schema-driven inspector, shortcuts and the
 *   command palette; Game Developers add panels, field editors, gizmos, tools and commands as
 *   **Editor Extensions**.
 *
 * - M11 (EDT-09): the Kit brush tool and "Kit Pieces" panel paint `kitGrid` cells (one undo step
 *   per stroke), Recipes drag from the asset browser into the viewport, the `recipe.overrides`
 *   field editor tunes params, and "Bake Recipe to GLB" uploads a baked mesh.
 *
 * Imports core, render (types), input, assets, world, net, ui, style, physics (types), procgen,
 * preact and @preact/signals; never `@toyart/engine`, never `three` (E7). The binding API contracts
 * are docs/architecture/m08-runtime-api.md §3.4–§19 and docs/architecture/m11-runtime-api.md §13.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";
import type { EditorHost } from "./src/host.ts";
import { createEditorSession, type EditorSession } from "./src/session/editor_session.ts";
import { mountShell } from "./src/shell/mount_shell.tsx";

export type {
  EditorElement,
  EditorHost,
  EditorInput,
  EditorPhysics,
  EditorRenderSeams,
  EditorStatusSource,
  EditorThumbnailCache,
  EditorUi,
  HostToolPanel,
  HotReplaceReport,
  MutableRay,
  PickHit,
  PickOptions,
  ScreenRectLike,
  ViewOverride,
} from "./src/host.ts";
export { Icon, type IconProps } from "./src/ui/icon.tsx";
export { IconButton, type IconButtonProps } from "./src/ui/icon_button.tsx";
export type {
  DockArea,
  DockSide,
  TabGroup,
  WorkspaceLayout,
} from "./src/workspace/workspace_layout.ts";
export type { WorkspaceState, WorkspaceTheme } from "./src/workspace/workspace_state.ts";
export { BUILT_IN_WORKSPACE_LAYOUTS } from "./src/workspace/built_in_layouts.ts";
export type {
  CriticalPreviewResult,
  LevelRecipeSetting,
} from "./src/generation/level_recipe_setting.ts";
export type {
  EditorChunkInfo,
  EditorOpenWorldSeam,
  TerrainBrushInput,
  TerrainEditResult,
} from "./src/open_world_seam.ts";
export type { EditorSession } from "./src/session/editor_session.ts";
export type { TestRunControl } from "./src/session/test_run.ts";
export type { EditorTestHooks } from "./src/session/test_hooks.ts";
export { createTestHooks as editorTestHooks } from "./src/session/test_hooks.ts";
export type { CommandStack, EditorCommand, HistoryEntry } from "./src/commands/command.ts";
export { compositeCommand } from "./src/commands/command.ts";
export { setComponentCommand, setFieldCommand } from "./src/commands/field_commands.ts";
export {
  despawnEntitiesCommand,
  renameCommand,
  reparentCommand,
  spawnEntitiesCommand,
} from "./src/commands/entity_commands.ts";
export { reorderCommand, setLevelSettingsCommand } from "./src/commands/document_commands.ts";
export type { Selection } from "./src/selection/selection.ts";
export type { Axis, GizmoAxes, Ray } from "./src/gizmos/gizmo_math.ts";
export {
  axisDragDistance,
  gizmoAxesFor,
  planeDragDelta,
  ringDragAngle,
  snap,
} from "./src/gizmos/gizmo_math.ts";
export { MOVE_SNAP_M, ROTATE_SNAP_DEG, SCALE_SNAP } from "./src/gizmos/snapping.ts";
export type { FieldWidget, NamedWidget } from "./src/inspector/inspector_model.ts";
export { inspectorModel } from "./src/inspector/inspector_model.ts";
export type {
  EditorContext,
  EditorExtension,
  EditorGizmo,
  EditorKeyEvent,
  EditorPanel,
  EditorPointerEvent,
  EditorTool,
  FieldEditor,
  FieldEditorRegistry,
  PaletteCommand,
} from "./src/extensions/define_extension.ts";
export { defineEditorExtension } from "./src/extensions/define_extension.ts";
export { editorErrors, editorErrorTemplates } from "./src/editor_errors.ts";
export type { KitCell } from "./src/kit_brush/kit_cells.ts";
export { setKitCellsCommand } from "./src/kit_brush/kit_commands.ts";
export type { KitBrushMode, KitBrushTestState } from "./src/kit_brush/kit_brush_state.ts";
export * from "./src/content_exports.ts";

/** Starts the editor in Edit Mode on `host`. Called once by the engine; later toggles reuse it. */
export function startEditor(host: EditorHost): EditorSession {
  const session = createEditorSession(host, mountShell);
  session.enter().catch((error) => {
    host.log.error("The editor could not enter Edit Mode.", error);
  });
  return session;
}

/** Package metadata. */
export const editorInfo: PackageInfo = {
  name: "@toyart/editor",
  version: "0.0.0",
  dependsOn: [
    "@toyart/core",
    "@toyart/render",
    "@toyart/input",
    "@toyart/assets",
    "@toyart/world",
    "@toyart/net",
    "@toyart/ui",
    "@toyart/style",
    "@toyart/physics",
    "@toyart/procgen",
  ],
};
