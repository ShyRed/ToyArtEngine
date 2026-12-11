/**
 * Workspace Layouts (EDT-28, M22 §7.1): a named arrangement of editor panels in three docks (left,
 * right, bottom) around the viewport. Each dock holds tab groups split along its long axis; each
 * group shows one active panel. Plain data, stored in the Workspace State (ADR 0140).
 *
 * @module
 */

/** A dock around the viewport. */
export type DockSide = "left" | "right" | "bottom";

/** The docks in drawing order. */
export const DOCK_SIDES: readonly DockSide[] = ["left", "right", "bottom"];

/** A named arrangement of panels. */
export interface WorkspaceLayout {
  /** camelCase, unique; built-ins are `level`, `terrain`, `debug`. */
  readonly name: string;
  /** String shown in the layout switcher. */
  readonly title: string;
  readonly docks: Readonly<Record<DockSide, DockArea>>;
  /**
   * Panels the Game Developer closed (implementation note: not in the contract's block). A panel
   * no group names is placed by its `EditorPanel.dock` unless it is listed here.
   */
  readonly hidden?: readonly string[];
}

/** One dock. */
export interface DockArea {
  /** px across the dock (width for left/right, height for bottom). */
  readonly size: number;
  readonly collapsed: boolean;
  /** Tab groups split along the dock's long axis, in order. */
  readonly groups: readonly TabGroup[];
}

/** Panels shown as tabs in one part of a dock. */
export interface TabGroup {
  /** Stable within the layout ("g1", …). */
  readonly id: string;
  readonly panels: readonly string[];
  readonly active: string | null;
  /** Share of the dock's long axis (the groups of a dock sum to 1). */
  readonly share: number;
}

/** TUNED (M22 §7.2): the smallest and largest dock size in px. */
export const MIN_DOCK_PX = 120;
export const MAX_DOCK_PX = 900;
/** TUNED (M22 §7.2): the smallest group along its dock's long axis, in px. */
export const MIN_GROUP_PX = 80;

/**
 * `size` rounded and clamped to the dock limits; `minPx` raises the lower limit (the largest
 * `EditorPanel.minSize` shown in the dock), never above {@link MAX_DOCK_PX}.
 */
export function clampDockSize(size: number, minPx: number = MIN_DOCK_PX): number {
  const min = Math.min(MAX_DOCK_PX, Math.max(MIN_DOCK_PX, Number.isFinite(minPx) ? minPx : 0));
  if (!Number.isFinite(size)) return min;
  return Math.round(Math.max(min, Math.min(MAX_DOCK_PX, size)));
}

/** Every panel name a layout's groups hold, in dock and group order. */
export function layoutPanels(layout: WorkspaceLayout): string[] {
  return DOCK_SIDES.flatMap((side) =>
    layout.docks[side].groups.flatMap((group) => [...group.panels])
  );
}

/** The dock and group holding `panel`, or null. */
export function findPanel(
  layout: WorkspaceLayout,
  panel: string,
): { readonly side: DockSide; readonly group: TabGroup; readonly index: number } | null {
  for (const side of DOCK_SIDES) {
    for (const group of layout.docks[side].groups) {
      const index = group.panels.indexOf(panel);
      if (index !== -1) return { side, group, index };
    }
  }
  return null;
}

/** A group id not used in `layout` ("g1", "g2", …). */
export function freshGroupId(layout: WorkspaceLayout): string {
  const used = new Set(DOCK_SIDES.flatMap((side) => layout.docks[side].groups.map((g) => g.id)));
  let n = 1;
  while (used.has(`g${n}`)) n++;
  return `g${n}`;
}
