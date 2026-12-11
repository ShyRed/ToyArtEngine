/**
 * The Workspace State store (M22 §7.1): canonical JSON (`formatDocument`) in
 * `localStorage["toyart.<project>.editor.workspace"]`, migrated on read. The first read without a
 * stored state migrates the M08 layout key and deletes it. A stored state that does not read logs
 * TAE9615 and is replaced by the defaults; one written by a newer editor is left untouched and the
 * session keeps its changes in memory (the settings rule). Every storage access is guarded.
 *
 * @module
 */

import { formatDocument } from "@toyart/assets";
import type { Logger } from "@toyart/core";
import { editorErrors } from "../editor_errors.ts";
import {
  LEGACY_LAYOUT_STORAGE_KEY,
  migrateLegacyLayout,
  migrateWorkspaceState,
} from "./workspace_migrations.ts";
import { clampAssetTile, defaultWorkspaceState, type WorkspaceState } from "./workspace_state.ts";
import { workspaceStateProblem } from "./workspace_validate.ts";

/** Storage as far as the workspace uses it (window.localStorage satisfies it). */
export interface WorkspaceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** What a read gives. */
export interface WorkspaceRead {
  readonly state: WorkspaceState;
  /** False when the stored state is newer than this editor: writes must not replace it. */
  readonly writable: boolean;
}

/** The storage key of a Project's Workspace State. */
export function workspaceStorageKey(project: string | null): string {
  return `toyart.${project ?? "default"}.editor.workspace`;
}

/** Guarded `getItem` (null when storage throws). */
function readItem(storage: WorkspaceStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** Reads, migrates and validates the stored state (see the module doc). */
export function readWorkspaceState(
  storage: WorkspaceStorage | null,
  project: string | null,
  log?: Pick<Logger, "warn">,
): WorkspaceRead {
  if (storage === null) return { state: defaultWorkspaceState(), writable: true };
  const text = readItem(storage, workspaceStorageKey(project));
  if (text === null) return { state: readLegacy(storage, project), writable: true };
  const invalid = (path: string, problem: string): WorkspaceRead => {
    log?.warn(editorErrors.invalidWorkspaceState({ path, problem }));
    return { state: defaultWorkspaceState(), writable: true };
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return invalid("(document)", "not JSON");
  }
  const migration = migrateWorkspaceState(parsed);
  if (migration.kind === "newer") return { state: defaultWorkspaceState(), writable: false };
  if (migration.kind === "invalid") return invalid(migration.path, migration.problem);
  const problem = workspaceStateProblem(migration.value);
  if (problem !== null) return invalid(problem.path, problem.problem);
  const state = migration.value as WorkspaceState;
  // A hand-edited tile size outside 64–160 px is clamped on read (dock sizes: `resolveLayout`).
  const tile = clampAssetTile(state.assets.tile);
  return {
    state: tile === state.assets.tile ? state : { ...state, assets: { ...state.assets, tile } },
    writable: true,
  };
}

/** The M08 layout migrated into a fresh state (stored under the new key, old key deleted). */
function readLegacy(storage: WorkspaceStorage, project: string | null): WorkspaceState {
  const legacy = readItem(storage, LEGACY_LAYOUT_STORAGE_KEY);
  if (legacy === null) return defaultWorkspaceState();
  let raw: unknown = null;
  try {
    raw = JSON.parse(legacy);
  } catch {
    // An unreadable M08 layout: start from the defaults and drop it.
  }
  const state = migrateLegacyLayout(raw);
  writeWorkspaceState(storage, project, state);
  try {
    storage.removeItem(LEGACY_LAYOUT_STORAGE_KEY);
  } catch {
    // Storage disabled: the old key stays and is migrated again next time.
  }
  return state;
}

/** Stores `state` canonically (ignored when storage is missing or throws). */
export function writeWorkspaceState(
  storage: WorkspaceStorage | null,
  project: string | null,
  state: WorkspaceState,
): void {
  try {
    storage?.setItem(workspaceStorageKey(project), formatDocument(state));
  } catch {
    // Private mode or quota: the arrangement lasts for this session only.
  }
}

/** The page's localStorage, or null where it is unavailable (headless: memory is used instead). */
export function browserWorkspaceStorage(): WorkspaceStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** A storage that lives in memory only (headless sessions and tests). */
export function memoryWorkspaceStorage(): WorkspaceStorage & {
  readonly items: Map<string, string>;
} {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}
