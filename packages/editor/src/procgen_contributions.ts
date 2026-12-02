/**
 * The editor's procedural content tools (EDT-09, M11 contract §13), written with the interfaces
 * Editor Extensions use: the Kit brush tool and its "Kit Pieces" panel, the `recipe.overrides`
 * field editor and the "Bake Recipe to GLB" palette command. Recipe drops live in the asset
 * browser (`recipes/recipe_list.tsx`).
 *
 * @module
 */

import type {
  EditorPanel,
  EditorTool,
  FieldEditor,
  PaletteCommand,
} from "./extensions/define_extension.ts";
import { KIT_PIECES_PANEL } from "./kit_brush/kit_brush_panel.tsx";
import { KIT_BRUSH_TOOL } from "./kit_brush/kit_brush_tool.ts";
import { BAKE_RECIPE_COMMAND } from "./recipes/bake_command.ts";
import { RECIPE_OVERRIDES_EDITOR } from "./recipes/overrides_editor.tsx";

/** Built-in panels of M11 (names reserved). */
export const PROCGEN_PANELS: readonly EditorPanel[] = [KIT_PIECES_PANEL];

/** Built-in viewport tools of M11 (toolbar buttons after Move, Rotate and Scale). */
export const PROCGEN_TOOLS: readonly EditorTool[] = [KIT_BRUSH_TOOL];

/** Built-in field editors of M11. */
export const PROCGEN_FIELD_EDITORS: readonly FieldEditor[] = [RECIPE_OVERRIDES_EDITOR];

/** Built-in palette commands of M11. */
export const PROCGEN_COMMANDS: readonly PaletteCommand[] = [BAKE_RECIPE_COMMAND];
