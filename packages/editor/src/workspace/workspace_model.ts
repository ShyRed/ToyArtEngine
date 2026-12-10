/**
 * The pure workspace model (M22 §7.1, §7.2): resolving a layout against the session's panels and
 * the reducer every drag, drop, keyboard move, close, resize and collapse goes through. Functions
 * return new layouts and never mutate their input.
 *
 * @module
 */

import {
  clampDockSize,
  DOCK_SIDES,
  type DockArea,
  type DockSide,
  findPanel,
  freshGroupId,
  MIN_GROUP_PX,
  type TabGroup,
  type WorkspaceLayout,
} from "./workspace_layout.ts";

/** A panel as the model sees it: its name, its home dock and its `EditorPanel.minSize`. */
export interface PanelSlot {
  readonly name: string;
  readonly dock: DockSide;
  /** The smallest size in px across its dock the panel stays usable at (absent: none). */
  readonly minSize?: number;
}

/** Where a dragged tab lands. */
export type DropTarget =
  /** Join the group's tab strip at `index`. */
  | { readonly kind: "tabs"; readonly groupId: string; readonly index: number }
  /** A new group before or after the group, taking half its share. */
  | { readonly kind: "split"; readonly groupId: string; readonly position: "before" | "after" }
  /** The dock itself: a new group when it is empty, else its last group; the dock expands. */
  | { readonly kind: "dock"; readonly side: DockSide };

/** Every change the shell makes to a layout. */
export type WorkspaceAction =
  | { readonly type: "activate"; readonly panel: string }
  | { readonly type: "drop"; readonly panel: string; readonly target: DropTarget }
  | { readonly type: "close"; readonly panel: string }
  | { readonly type: "show"; readonly panel: string; readonly dock: DockSide }
  | { readonly type: "resizeDock"; readonly side: DockSide; readonly size: number }
  | {
    readonly type: "resizeGroups";
    readonly side: DockSide;
    /** The splitter between group `index` and `index + 1`. */
    readonly index: number;
    readonly deltaPx: number;
    /** The dock's long-axis length in px. */
    readonly lengthPx: number;
  }
  | { readonly type: "setCollapsed"; readonly side: DockSide; readonly collapsed: boolean };

/** Groups with their shares scaled to sum 1 (equal shares when none is positive). */
function normalizeShares(groups: readonly TabGroup[]): TabGroup[] {
  const total = groups.reduce((sum, group) => sum + Math.max(0, group.share), 0);
  return groups.map((group) => ({
    ...group,
    share: total > 0 ? Math.max(0, group.share) / total : 1 / groups.length,
  }));
}

/** `layout` with one dock replaced. */
function withDock(layout: WorkspaceLayout, side: DockSide, dock: DockArea): WorkspaceLayout {
  return { ...layout, docks: { ...layout.docks, [side]: dock } };
}

/** `layout` with `panel` taken out of its group (an emptied group is removed). */
function withoutPanel(layout: WorkspaceLayout, panel: string): WorkspaceLayout {
  const found = findPanel(layout, panel);
  if (found === null) return layout;
  const dock = layout.docks[found.side];
  const groups: TabGroup[] = [];
  for (const group of dock.groups) {
    if (group !== found.group) {
      groups.push(group);
      continue;
    }
    const panels = group.panels.filter((name) => name !== panel);
    if (panels.length === 0) continue;
    const active = group.active === panel
      ? panels[Math.min(found.index, panels.length - 1)]
      : group.active;
    groups.push({ ...group, panels, active });
  }
  return withDock(layout, found.side, { ...dock, groups: normalizeShares(groups) });
}

/** The side holding group `id`, or null. */
function sideOfGroup(layout: WorkspaceLayout, id: string): DockSide | null {
  return DOCK_SIDES.find((side) => layout.docks[side].groups.some((g) => g.id === id)) ?? null;
}

/** `panel` (already removed elsewhere) added to `side`'s last group, or a new group. */
function addToDock(layout: WorkspaceLayout, side: DockSide, panel: string): WorkspaceLayout {
  const dock = layout.docks[side];
  const last = dock.groups[dock.groups.length - 1];
  const groups = last === undefined
    ? [{ id: freshGroupId(layout), panels: [panel], active: panel, share: 1 }]
    : [...dock.groups.slice(0, -1), { ...last, panels: [...last.panels, panel], active: panel }];
  return withDock(layout, side, { ...dock, collapsed: false, groups });
}

/** The layout with `panel` dropped on `target` (the source group loses it first). */
function drop(layout: WorkspaceLayout, panel: string, target: DropTarget): WorkspaceLayout {
  if (target.kind === "dock") {
    return addToDock(withoutPanel(layout, panel), target.side, panel);
  }
  const source = findPanel(layout, panel);
  if (
    target.kind === "split" && source !== null && source.group.id === target.groupId &&
    source.group.panels.length === 1
  ) {
    return layout; // splitting a group off itself changes nothing
  }
  let index = target.kind === "tabs" ? target.index : 0;
  if (target.kind === "tabs" && source?.group.id === target.groupId && source.index < index) {
    index--; // the tab left its old place before the drop index
  }
  const removed = withoutPanel(layout, panel);
  const side = sideOfGroup(removed, target.groupId);
  if (side === null) return layout; // the target group was the emptied source group
  const dock = removed.docks[side];
  const groups: TabGroup[] = [];
  for (const group of dock.groups) {
    if (group.id !== target.groupId) {
      groups.push(group);
      continue;
    }
    if (target.kind === "tabs") {
      const panels = [...group.panels];
      panels.splice(Math.max(0, Math.min(index, panels.length)), 0, panel);
      groups.push({ ...group, panels, active: panel });
      continue;
    }
    const half = group.share / 2;
    const added = { id: freshGroupId(removed), panels: [panel], active: panel, share: half };
    if (target.position === "before") groups.push(added, { ...group, share: half });
    else groups.push({ ...group, share: half }, added);
  }
  return withDock(removed, side, { ...dock, collapsed: false, groups: normalizeShares(groups) });
}

/** The shares of groups `index` and `index + 1` moved by `deltaPx` (each keeps ≥ 80 px). */
function resizeGroups(
  dock: DockArea,
  index: number,
  deltaPx: number,
  lengthPx: number,
): DockArea {
  const first = dock.groups[index];
  const second = dock.groups[index + 1];
  if (first === undefined || second === undefined || !(lengthPx > 0)) return dock;
  const pair = first.share + second.share;
  const min = Math.min(MIN_GROUP_PX / lengthPx, pair / 2);
  const share = Math.max(min, Math.min(pair - min, first.share + deltaPx / lengthPx));
  const groups = dock.groups.map((group, at) =>
    at === index
      ? { ...group, share }
      : at === index + 1
      ? { ...group, share: pair - share }
      : group
  );
  return { ...dock, groups };
}

/** Applies one action; returns the same layout object when nothing changed. */
export function applyWorkspaceAction(
  layout: WorkspaceLayout,
  action: WorkspaceAction,
): WorkspaceLayout {
  switch (action.type) {
    case "activate": {
      const found = findPanel(layout, action.panel);
      if (found === null) return layout;
      const dock = layout.docks[found.side];
      const groups = dock.groups.map((group) =>
        group === found.group ? { ...group, active: action.panel } : group
      );
      return withDock(layout, found.side, { ...dock, collapsed: false, groups });
    }
    case "drop":
      return drop(layout, action.panel, action.target);
    case "close": {
      if (findPanel(layout, action.panel) === null) return layout;
      const hidden = [...(layout.hidden ?? []).filter((n) => n !== action.panel), action.panel];
      return { ...withoutPanel(layout, action.panel), hidden };
    }
    case "show": {
      const hidden = (layout.hidden ?? []).filter((name) => name !== action.panel);
      const shown = { ...layout, hidden };
      if (findPanel(layout, action.panel) !== null) {
        return applyWorkspaceAction(shown, { type: "activate", panel: action.panel });
      }
      return addToDock(shown, action.dock, action.panel);
    }
    case "resizeDock": {
      const dock = layout.docks[action.side];
      const size = clampDockSize(action.size);
      return size === dock.size ? layout : withDock(layout, action.side, { ...dock, size });
    }
    case "resizeGroups": {
      const dock = layout.docks[action.side];
      return withDock(
        layout,
        action.side,
        resizeGroups(dock, action.index, action.deltaPx, action.lengthPx),
      );
    }
    case "setCollapsed": {
      const dock = layout.docks[action.side];
      if (dock.collapsed === action.collapsed) return layout;
      return withDock(layout, action.side, { ...dock, collapsed: action.collapsed });
    }
  }
}

/**
 * `layout` against the session's panels (§7.1): unknown names leave their groups, a group left
 * empty is dropped, shares sum to 1 again, and every known panel no group names (and not closed)
 * joins its home dock's last group (a new group when the dock has none). Each dock's size is
 * clamped to 120–900 px (§7.2), raised to the largest `minSize` of the panels it shows (the
 * active tab of each group), so a stored or dragged size never leaves those limits.
 */
export function resolveLayout(
  layout: WorkspaceLayout,
  panels: readonly PanelSlot[],
): WorkspaceLayout {
  const known = new Set(panels.map((panel) => panel.name));
  let resolved = layout;
  for (const side of DOCK_SIDES) {
    const dock = layout.docks[side];
    const groups: TabGroup[] = [];
    for (const group of dock.groups) {
      const names = group.panels.filter((name) => known.has(name));
      if (names.length === 0) continue;
      const active = group.active !== null && names.includes(group.active)
        ? group.active
        : names[0];
      groups.push({ ...group, panels: names, active });
    }
    resolved = withDock(resolved, side, { ...dock, groups: normalizeShares(groups) });
  }
  const hidden = new Set(layout.hidden ?? []);
  for (const panel of panels) {
    if (hidden.has(panel.name) || findPanel(resolved, panel.name) !== null) continue;
    const dock = resolved.docks[panel.dock];
    const last = dock.groups[dock.groups.length - 1];
    const groups = last === undefined
      ? [{ id: freshGroupId(resolved), panels: [panel.name], active: panel.name, share: 1 }]
      : [...dock.groups.slice(0, -1), { ...last, panels: [...last.panels, panel.name] }];
    resolved = withDock(resolved, panel.dock, { ...dock, groups });
  }
  return withClampedDockSizes(resolved, panels);
}

/** Every dock's size clamped to the dock limits and the `minSize` of the panels it shows. */
function withClampedDockSizes(
  layout: WorkspaceLayout,
  panels: readonly PanelSlot[],
): WorkspaceLayout {
  const minSizes = new Map(panels.map((panel) => [panel.name, panel.minSize ?? 0]));
  let clamped = layout;
  for (const side of DOCK_SIDES) {
    const dock = layout.docks[side];
    const shown = dock.groups.map((group) => minSizes.get(group.active ?? "") ?? 0);
    const size = clampDockSize(dock.size, Math.max(0, ...shown));
    if (size !== dock.size) clamped = withDock(clamped, side, { ...dock, size });
  }
  return clamped;
}
