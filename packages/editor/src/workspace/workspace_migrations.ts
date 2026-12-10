/**
 * Workspace State migrations (M22 §7.1): stored documents are migrated to the current
 * `formatVersion` on read, and the M08 shell layout (`toyart.editor.layout`: dock sizes, collapsed
 * flags, hidden panels) becomes the `level` layout once. Fixtures live in `testdata/`.
 *
 * @module
 */

import { BUILT_IN_WORKSPACE_LAYOUTS } from "./built_in_layouts.ts";
import { clampDockSize, DOCK_SIDES, type WorkspaceLayout } from "./workspace_layout.ts";
import { defaultWorkspaceState, WORKSPACE_FORMAT_VERSION } from "./workspace_state.ts";
import type { WorkspaceState } from "./workspace_state.ts";

/** The M08 localStorage key of the shell layout (read once, then deleted). */
export const LEGACY_LAYOUT_STORAGE_KEY = "toyart.editor.layout";

/**
 * Steps from version `n` to `n + 1`, by `n`. Version 1 is the first, so there are none yet; a
 * format change adds its step here plus a fixture in `testdata/`.
 */
const STEPS: Readonly<Record<number, (document: Record<string, unknown>) => unknown>> = {};

/** The outcome of migrating a stored value. */
export type WorkspaceMigration =
  | { readonly kind: "migrated"; readonly value: unknown }
  /** Written by a newer editor: left untouched (the session keeps its changes in memory). */
  | { readonly kind: "newer"; readonly formatVersion: number }
  | { readonly kind: "invalid"; readonly path: string; readonly problem: string };

/** `value` (a parsed stored document) migrated to the current version; not yet validated. */
export function migrateWorkspaceState(value: unknown): WorkspaceMigration {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { kind: "invalid", path: "(document)", problem: "not an object" };
  }
  let document = value as Record<string, unknown>;
  const version = document.formatVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return { kind: "invalid", path: "formatVersion", problem: "not a positive integer" };
  }
  if (version > WORKSPACE_FORMAT_VERSION) return { kind: "newer", formatVersion: version };
  for (let from = version; from < WORKSPACE_FORMAT_VERSION; from++) {
    const step = STEPS[from];
    if (step === undefined) {
      return { kind: "invalid", path: "formatVersion", problem: `no migration from ${from}` };
    }
    document = step(document) as Record<string, unknown>;
  }
  return { kind: "migrated", value: document };
}

/** The `level` layout's definition. */
function levelDefinition(): WorkspaceLayout {
  return BUILT_IN_WORKSPACE_LAYOUTS.find((layout) => layout.name === "level")!;
}

/**
 * A fresh Workspace State whose `level` layout carries the M08 layout's dock sizes, collapsed
 * flags and hidden panels. Unreadable parts keep the `level` definition's values.
 */
export function migrateLegacyLayout(raw: unknown): WorkspaceState {
  const state = defaultWorkspaceState();
  if (typeof raw !== "object" || raw === null) return state;
  const legacy = raw as Record<string, unknown>;
  const definition = levelDefinition();
  const docks = { ...definition.docks };
  for (const side of DOCK_SIDES) {
    const dock = legacy[side] as { size?: unknown; collapsed?: unknown } | undefined;
    if (typeof dock !== "object" || dock === null) continue;
    docks[side] = {
      ...docks[side],
      size: typeof dock.size === "number" ? clampDockSize(dock.size) : docks[side].size,
      collapsed: typeof dock.collapsed === "boolean" ? dock.collapsed : docks[side].collapsed,
    };
  }
  const panels = legacy.panels as Record<string, unknown> | undefined;
  const hidden = typeof panels === "object" && panels !== null
    ? Object.entries(panels).filter(([, visible]) => visible === false).map(([name]) => name)
    : [];
  const level: WorkspaceLayout = { ...definition, docks, ...(hidden.length > 0 ? { hidden } : {}) };
  return { ...state, layouts: { level: removeHiddenFromGroups(level) } };
}

/** The layout's groups without the panels it lists as hidden (emptied groups removed). */
function removeHiddenFromGroups(layout: WorkspaceLayout): WorkspaceLayout {
  const hidden = new Set(layout.hidden ?? []);
  if (hidden.size === 0) return layout;
  const docks = { ...layout.docks };
  for (const side of DOCK_SIDES) {
    const groups = docks[side].groups
      .map((group) => {
        const panels = group.panels.filter((name) => !hidden.has(name));
        const active = group.active !== null && panels.includes(group.active)
          ? group.active
          : panels[0] ?? null;
        return { ...group, panels, active };
      })
      .filter((group) => group.panels.length > 0);
    const total = groups.reduce((sum, group) => sum + group.share, 0);
    docks[side] = {
      ...docks[side],
      groups: groups.map((group) => ({ ...group, share: group.share / total })),
    };
  }
  return { ...layout, docks };
}
