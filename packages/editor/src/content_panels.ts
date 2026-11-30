/**
 * The content panels and palette commands of stream B2 (M08 §22.1): the shell mounts
 * `CONTENT_PANELS` next to its own panels and the palette lists `CONTENT_COMMANDS` (`editor.save`,
 * `editor.newLevel`, `editor.openLevel`, `editor.createPrefab`, ...). B2 owns this file and
 * replaces these empty stubs.
 *
 * @module
 */

import type { EditorPanel, PaletteCommand } from "./extensions/define_extension.ts";

/** B2's panels (assets, problems, style, physics, levelSettings, levels, layers). */
export const CONTENT_PANELS: readonly EditorPanel[] = [];

/** B2's palette commands (save, Level management, Prefab flows). */
export const CONTENT_COMMANDS: readonly PaletteCommand[] = [];
