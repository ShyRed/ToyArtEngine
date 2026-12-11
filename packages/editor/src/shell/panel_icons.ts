/**
 * Tab icons of the built-in panels (M22 §7): a panel's own `EditorPanel.icon` wins; built-in
 * panels written before M22 get theirs here; anything else shows its title only.
 *
 * @module
 */

import type { EditorPanel } from "../extensions/define_extension.ts";
import type { IconName } from "../ui/ui_imports.ts";

/** Icon names of the built-in panels by panel name. */
export const PANEL_ICONS: Readonly<Record<string, IconName>> = {
  hierarchy: "list",
  inspector: "sliders",
  history: "history",
  assets: "package",
  problems: "alert-triangle",
  style: "palette",
  physics: "box",
  levelSettings: "settings",
  levels: "level",
  layers: "layers",
  kitPieces: "kit-brush",
  terrain: "terrain-brush",
  worldMap: "map",
  devTools: "bug",
  profiler: "gauge",
  network: "network",
  console: "terminal",
};

/** The icon of a panel's tab, or undefined. */
export function panelIcon(panel: Pick<EditorPanel, "name" | "icon">): IconName | undefined {
  return panel.icon ?? PANEL_ICONS[panel.name];
}
