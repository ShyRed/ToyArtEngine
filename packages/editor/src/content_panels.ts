/**
 * The content tools' panels, gizmo and palette commands (stream B2, M08 §22.1), written with the
 * same interfaces Editor Extensions use (§10.2). The shell mounts `CONTENT_PANELS` in their docks,
 * draws `CONTENT_GIZMOS` for selected Entities, lists `CONTENT_COMMANDS` in the palette and mounts
 * `ContentDialogs` (from `src/save/save_dialogs.tsx`) once.
 *
 * @module
 */

import { ASSETS_PANEL } from "./assets_panel/assets_panel.tsx";
import { LAYERS_PANEL } from "./layers/layers_panel.tsx";
import { LEVEL_SETTINGS_PANEL } from "./levels/level_settings_panel.tsx";
import { LEVELS_PANEL } from "./levels/levels_panel.tsx";
import { COLLIDER_SIZE_GIZMO } from "./physics_panel/collider_gizmo.tsx";
import { PHYSICS_PANEL } from "./physics_panel/physics_panel.tsx";
import {
  closeIsolation,
  revertSelectedOverrides,
  saveIsolatedPrefab,
  selectedInstance,
} from "./prefab_editing/prefab_actions.tsx";
import { PROBLEMS_PANEL } from "./problems/problems_panel.tsx";
import { contentStateOf } from "./save/content_state.ts";
import type { ContentContext, ContentGizmo, ContentPanel } from "./save/seams.ts";
import { STYLE_PANEL } from "./style_panel/style_panel.tsx";

/** The built-in content panels (names reserved, TAE9604 when an extension reuses one). */
export const CONTENT_PANELS: readonly ContentPanel[] = [
  LEVELS_PANEL,
  LAYERS_PANEL,
  STYLE_PANEL,
  PHYSICS_PANEL,
  LEVEL_SETTINGS_PANEL,
  ASSETS_PANEL,
  PROBLEMS_PANEL,
];

/** The built-in content gizmos. */
export const CONTENT_GIZMOS: readonly ContentGizmo[] = [COLLIDER_SIZE_GIZMO];

/** A palette command (§10.2 `PaletteCommand`). */
export interface ContentCommand {
  readonly id: string;
  readonly title: string;
  readonly shortcut?: string;
  run(context: ContentContext): void | Promise<void>;
}

/** The content tools' palette commands (ids `editor.<camelCase>`, §21.4). */
export const CONTENT_COMMANDS: readonly ContentCommand[] = [
  {
    id: "editor.save",
    title: "Save Level",
    async run(context) {
      // While a Prefab is isolated the World holds the Prefab, not the Level: save the Prefab.
      const state = contentStateOf(context);
      if (state.isolation.value !== null) await saveIsolatedPrefab(context);
      else await state.save.save();
    },
  },
  {
    id: "editor.newLevel",
    title: "New Level",
    run(context) {
      contentStateOf(context).dialog.value = "newLevel";
    },
  },
  {
    id: "editor.createPrefab",
    title: "Create Prefab from selection",
    run(context) {
      contentStateOf(context).dialog.value = "createPrefab";
    },
  },
  {
    id: "editor.applyOverrides",
    title: "Apply the selected instance's overrides to its Prefab",
    run(context) {
      const state = contentStateOf(context);
      if (selectedInstance(context) === null) {
        state.save.toast("Select a Prefab instance to apply its overrides.");
      } else {
        state.dialog.value = "applyOverrides";
      }
    },
  },
  {
    id: "editor.revertOverrides",
    title: "Revert the selected instance's overrides",
    run: (context) => revertSelectedOverrides(context),
  },
  {
    id: "editor.closePrefab",
    title: "Close the Prefab edited in isolation",
    run: (context) => closeIsolation(context),
  },
  {
    id: "editor.showColliders",
    title: "Show colliders",
    run(context) {
      const physics = context.host.physics;
      if (physics !== null) physics.debugView = !physics.debugView;
    },
  },
  {
    id: "editor.refreshProblems",
    title: "Check for problems",
    run: (context) => contentStateOf(context).refreshProblems(),
  },
];
