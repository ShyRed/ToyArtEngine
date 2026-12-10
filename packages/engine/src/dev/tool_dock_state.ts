/**
 * The Tool Dock's state (M22 §12.3): which engine tool panels are open, which tab is active and
 * how wide the dock is, plus the pure transitions the dock and the dev keys apply and the stored
 * form in `localStorage["toyart.<project>.tooldock"]`. A stored value that does not read is
 * replaced by the default (the dock is a dev convenience; nothing else depends on it).
 *
 * The Studio variant of the dock follows the editor's Workspace State (`theme` of
 * `localStorage["toyart.<project>.editor.workspace"]`, M22 §6.2), dark when there is none.
 *
 * Internal module.
 *
 * @module
 */

import { TOOL_PANEL_NAMES, type ToolPanelName } from "./tool_panel.ts";

/** Open panels, the active tab and the width of the Tool Dock. */
export interface ToolDockState {
  /** Open panels in tab order. */
  readonly open: readonly ToolPanelName[];
  /** The shown tab (one of `open`), or null when nothing is open. */
  readonly active: ToolPanelName | null;
  /** Width in CSS px. */
  readonly width: number;
}

/** Width of a fresh Tool Dock, px (TUNED). */
export const TOOL_DOCK_DEFAULT_WIDTH = 360;
/** Narrowest Tool Dock, px (TUNED). */
export const TOOL_DOCK_MIN_WIDTH = 240;
/** Widest Tool Dock, px (TUNED; CSS also caps it at 90 % of the viewport). */
export const TOOL_DOCK_MAX_WIDTH = 900;
/** Resize step of an arrow key on the resize edge, px (Shift: ×4, as the editor's docks). */
export const TOOL_DOCK_RESIZE_STEP = 8;

/** The Tool Dock with nothing open. */
export const EMPTY_TOOL_DOCK: ToolDockState = {
  open: [],
  active: null,
  width: TOOL_DOCK_DEFAULT_WIDTH,
};

/** The localStorage key of a Project's Tool Dock (`project`: the Project name, else "game"). */
export function toolDockStorageKey(project: string): string {
  return `toyart.${project}.tooldock`;
}

/** The localStorage key of the editor's Workspace State (M22 §7.1). */
export function workspaceStorageKey(project: string): string {
  return `toyart.${project}.editor.workspace`;
}

/** `width` rounded and clamped to the Tool Dock's limits. */
export function clampToolDockWidth(width: number): number {
  if (!Number.isFinite(width)) return TOOL_DOCK_DEFAULT_WIDTH;
  return Math.min(TOOL_DOCK_MAX_WIDTH, Math.max(TOOL_DOCK_MIN_WIDTH, Math.round(width)));
}

/**
 * A hotkey on `name`: opens and shows it; when it is already the shown tab, closes it (M22
 * §12.3).
 */
export function toggleToolDockPanel(state: ToolDockState, name: ToolPanelName): ToolDockState {
  if (state.active === name) return closeToolDockPanel(state, name);
  return showToolDockPanel(state, name);
}

/** Opens `name` (in {@link TOOL_PANEL_NAMES} order) and makes it the shown tab. */
export function showToolDockPanel(state: ToolDockState, name: ToolPanelName): ToolDockState {
  const open = state.open.includes(name)
    ? state.open
    : TOOL_PANEL_NAMES.filter((panel) => panel === name || state.open.includes(panel));
  return { ...state, open, active: name };
}

/** Closes `name`; when it was shown, the tab before it (else the first) is shown next. */
export function closeToolDockPanel(state: ToolDockState, name: ToolPanelName): ToolDockState {
  const index = state.open.indexOf(name);
  if (index < 0) return state;
  const open = state.open.filter((panel) => panel !== name);
  const active = state.active !== name ? state.active : (open[Math.max(0, index - 1)] ?? null);
  return { ...state, open, active };
}

/** The state with a new (clamped) width. */
export function resizeToolDock(state: ToolDockState, width: number): ToolDockState {
  return { ...state, width: clampToolDockWidth(width) };
}

/** The stored text of `state` (JSON). */
export function writeToolDockState(state: ToolDockState): string {
  return JSON.stringify({ open: state.open, active: state.active, width: state.width });
}

/** The state stored as `text`; the empty dock for null or anything that does not read. */
export function readToolDockState(text: string | null): ToolDockState {
  if (text === null) return EMPTY_TOOL_DOCK;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return EMPTY_TOOL_DOCK;
  }
  if (value === null || typeof value !== "object") return EMPTY_TOOL_DOCK;
  const record = value as { open?: unknown; active?: unknown; width?: unknown };
  const listed = Array.isArray(record.open) ? record.open : [];
  const open = TOOL_PANEL_NAMES.filter((name) => listed.includes(name));
  const active = open.find((name) => name === record.active) ?? open[0] ?? null;
  const width = typeof record.width === "number"
    ? clampToolDockWidth(record.width)
    : TOOL_DOCK_DEFAULT_WIDTH;
  return { open, active, width };
}

/** The Studio variant of the engine's tools. */
export type ToolStudioVariant = "dark" | "light";

/**
 * The Studio variant the editor's stored Workspace State names (`theme`; `system` follows
 * `prefersLight`), dark without one.
 */
export function studioVariantOf(
  workspaceText: string | null,
  prefersLight: boolean,
): ToolStudioVariant {
  if (workspaceText === null) return "dark";
  try {
    const theme = (JSON.parse(workspaceText) as { theme?: unknown } | null)?.theme;
    if (theme === "light") return "light";
    if (theme === "system") return prefersLight ? "light" : "dark";
  } catch {
    // An unreadable Workspace State is the editor's to report (TAE9615); the dock stays dark.
  }
  return "dark";
}
