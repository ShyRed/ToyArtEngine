/**
 * The editor's Open World tools (M13 contract §16), written with the interfaces Editor Extensions
 * use: the Terrain brush tool (EDT-10) with its "Terrain" panel, and the "World Map" panel
 * (EDT-21). Both read and drive the Game through `EditorHost.openWorld`.
 *
 * @module
 */

import type { EditorPanel, EditorTool } from "./extensions/define_extension.ts";
import { TERRAIN_PANEL } from "./terrain_brush/terrain_brush_panel.tsx";
import { TERRAIN_BRUSH_TOOL } from "./terrain_brush/terrain_brush_tool.ts";
import { WORLD_MAP_PANEL } from "./world_map/world_map_panel.tsx";

/** Built-in panels of M13 (names reserved). */
export const OPEN_WORLD_PANELS: readonly EditorPanel[] = [TERRAIN_PANEL, WORLD_MAP_PANEL];

/** Built-in viewport tools of M13 (toolbar buttons after the Kit brush). */
export const OPEN_WORLD_TOOLS: readonly EditorTool[] = [TERRAIN_BRUSH_TOOL];
