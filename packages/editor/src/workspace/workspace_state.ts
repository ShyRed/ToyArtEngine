/**
 * The Workspace State (M22 §7.1): per Project, the active Workspace Layout, the Game Developer's
 * arrangement of each layout, the Studio Theme variant, the collapsed inspector sections and the
 * asset browser view. A Data Document (`type: "workspaceState"`) stored canonical in localStorage.
 *
 * @module
 */

import { DEFAULT_WORKSPACE_LAYOUT } from "./built_in_layouts.ts";
import type { WorkspaceLayout } from "./workspace_layout.ts";

/** The Studio Theme variant setting; `system` follows `prefers-color-scheme`. */
export type WorkspaceTheme = "dark" | "light" | "system";

/** The asset browser view (M22 §10). */
export interface WorkspaceAssetsView {
  readonly view: "grid" | "list";
  /** Tile size in px (64–160). */
  readonly tile: number;
}

/** What the editor remembers about its workspace, per Project. */
export interface WorkspaceState {
  readonly type: "workspaceState";
  readonly formatVersion: 1;
  readonly active: string;
  /** The Player's arrangement per layout name (absent: the layout's definition). */
  readonly layouts: Readonly<Record<string, WorkspaceLayout>>;
  readonly theme: WorkspaceTheme;
  /** Collapsed inspector sections, by Component name (§9). */
  readonly collapsedSections: readonly string[];
  /** Asset browser view (§10). */
  readonly assets: WorkspaceAssetsView;
}

/** The current `formatVersion` of the Workspace State. */
export const WORKSPACE_FORMAT_VERSION = 1;

/** TUNED (M22 §10): the asset tile size range and default, in px. */
export const MIN_ASSET_TILE_PX = 64;
export const MAX_ASSET_TILE_PX = 160;
export const DEFAULT_ASSET_TILE_PX = 96;

/** A fresh Workspace State: the `level` layout, the dark theme, nothing collapsed, a grid. */
export function defaultWorkspaceState(): WorkspaceState {
  return {
    type: "workspaceState",
    formatVersion: WORKSPACE_FORMAT_VERSION,
    active: DEFAULT_WORKSPACE_LAYOUT,
    layouts: {},
    theme: "dark",
    collapsedSections: [],
    assets: { view: "grid", tile: DEFAULT_ASSET_TILE_PX },
  };
}

/** `tile` rounded and clamped to the asset tile range. */
export function clampAssetTile(tile: number): number {
  if (!Number.isFinite(tile)) return DEFAULT_ASSET_TILE_PX;
  return Math.round(Math.max(MIN_ASSET_TILE_PX, Math.min(MAX_ASSET_TILE_PX, tile)));
}
