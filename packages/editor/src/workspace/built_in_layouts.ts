/**
 * The built-in Workspace Layouts (M22 §7.1): `level`, `terrain` and `debug`. Panel names a
 * session does not have (no Game server, no dev tools) are skipped when a layout is resolved.
 *
 * @module
 */

import type { DockArea, DockSide, WorkspaceLayout } from "./workspace_layout.ts";

/** One dock in shorthand: tab groups as panel lists. */
interface DockShorthand {
  readonly size: number;
  readonly collapsed?: boolean;
  readonly groups: readonly (readonly string[])[];
}

/** A layout from shorthand docks; groups share their dock evenly, ids run g1, g2, … */
export function layoutFromShorthand(
  name: string,
  title: string,
  docks: Readonly<Record<DockSide, DockShorthand>>,
): WorkspaceLayout {
  let next = 1;
  const dock = (shorthand: DockShorthand): DockArea => ({
    size: shorthand.size,
    collapsed: shorthand.collapsed ?? false,
    groups: shorthand.groups.map((panels) => ({
      id: `g${next++}`,
      panels: [...panels],
      active: panels[0] ?? null,
      share: 1 / shorthand.groups.length,
    })),
  });
  return {
    name,
    title,
    docks: { left: dock(docks.left), right: dock(docks.right), bottom: dock(docks.bottom) },
  };
}

/** Level editing: the default layout (the M08 arrangement plus History and Console). */
const LEVEL = layoutFromShorthand("level", "Level", {
  left: { size: 260, groups: [["hierarchy", "levels", "layers"]] },
  right: { size: 320, groups: [["inspector", "style", "physics"], ["history"]] },
  bottom: { size: 200, collapsed: true, groups: [["assets", "problems", "console"]] },
});

/** Terrain and Open World work. */
const TERRAIN = layoutFromShorthand("terrain", "Terrain", {
  left: { size: 240, groups: [["hierarchy"]] },
  right: { size: 320, groups: [["terrain", "generation"], ["inspector"]] },
  bottom: { size: 220, groups: [["assets"], ["worldMap"]] },
});

/** Engine tools next to the viewport. */
const DEBUG = layoutFromShorthand("debug", "Debug", {
  left: { size: 240, collapsed: true, groups: [] },
  right: { size: 360, groups: [["devTools", "network"], ["profiler"]] },
  bottom: { size: 220, groups: [["console", "problems"]] },
});

/** The built-in Workspace Layouts, in switcher order (Ctrl+1/2/3). */
export const BUILT_IN_WORKSPACE_LAYOUTS: readonly WorkspaceLayout[] = [LEVEL, TERRAIN, DEBUG];

/** Name of the layout a fresh Workspace State activates. */
export const DEFAULT_WORKSPACE_LAYOUT = "level";
