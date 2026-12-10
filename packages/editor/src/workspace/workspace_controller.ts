/**
 * The session's workspace (M22 §7.2): the Workspace State as a signal, the active layout resolved
 * against the session's panels, and every change (reducer actions, layout switch, reset, theme,
 * inspector sections, asset view). Changes persist at most once per 250 ms and on `flush()`
 * (the shell calls it on `pagehide`).
 *
 * @module
 */

import { computed, type ReadonlySignal, signal } from "@preact/signals";
import type { Logger } from "@toyart/core";
import { BUILT_IN_WORKSPACE_LAYOUTS, DEFAULT_WORKSPACE_LAYOUT } from "./built_in_layouts.ts";
import type { DockSide, WorkspaceLayout } from "./workspace_layout.ts";
import {
  applyWorkspaceAction,
  type PanelSlot,
  resolveLayout,
  type WorkspaceAction,
} from "./workspace_model.ts";
import {
  clampAssetTile,
  type WorkspaceAssetsView,
  type WorkspaceState,
  type WorkspaceTheme,
} from "./workspace_state.ts";
import {
  readWorkspaceState,
  type WorkspaceStorage,
  writeWorkspaceState,
} from "./workspace_store.ts";

/** TUNED (M22 §7.2): the shortest time between two writes of the Workspace State. */
export const WORKSPACE_PERSIST_INTERVAL_MS = 250;

/** Runs `run` after `ms`; returns the cancel. The default uses `setTimeout`. */
export type WorkspaceScheduler = (run: () => void, ms: number) => () => void;

/** Options of {@link createWorkspaceController}. */
export interface WorkspaceControllerOptions {
  readonly storage: WorkspaceStorage | null;
  readonly project: string | null;
  readonly log?: Pick<Logger, "warn">;
  /** The session's panels (read on every resolve; the registry is fixed per session). */
  readonly panels: readonly PanelSlot[];
  /** Game-defined layouts (already validated, TAE9616), after the built-ins. */
  readonly extensionLayouts?: readonly WorkspaceLayout[];
  /** Absent: every change is written at once (headless sessions, tests). */
  readonly schedule?: WorkspaceScheduler;
  readonly now?: () => number;
}

/** The workspace of one editor session. */
export interface WorkspaceController {
  readonly state: ReadonlySignal<WorkspaceState>;
  /** Every layout definition: built-ins, then Extension layouts. */
  readonly definitions: readonly WorkspaceLayout[];
  /** The active layout (the stored arrangement or the definition), resolved against the panels. */
  readonly layout: ReadonlySignal<WorkspaceLayout>;
  dispatch(action: WorkspaceAction): void;
  /** Activates a layout by name (its own arrangement is kept); unknown names are ignored. */
  activateLayout(name: string): void;
  /** Replaces the active layout's arrangement with its definition. */
  reset(): void;
  /** Makes `panel` visible and the active tab of its group (placed in `dock` when closed). */
  showPanel(panel: string, dock: DockSide): void;
  setTheme(theme: WorkspaceTheme): void;
  /** Switches dark and light (`system` switches to the opposite of `systemVariant`). */
  toggleTheme(systemVariant: "dark" | "light"): void;
  setSectionCollapsed(component: string, collapsed: boolean): void;
  setAssetsView(view: Partial<WorkspaceAssetsView>): void;
  /** Writes a pending change now. */
  flush(): void;
  /** Flushes and stops the timer. */
  dispose(): void;
}

/** Creates the workspace of a session from its stored state. */
export function createWorkspaceController(
  options: WorkspaceControllerOptions,
): WorkspaceController {
  const read = readWorkspaceState(options.storage, options.project, options.log);
  const state = signal<WorkspaceState>(read.state);
  const definitions = [...BUILT_IN_WORKSPACE_LAYOUTS, ...(options.extensionLayouts ?? [])];
  const definitionOf = (name: string) =>
    definitions.find((layout) => layout.name === name) ??
      definitions.find((layout) => layout.name === DEFAULT_WORKSPACE_LAYOUT)!;
  const activeName = () => definitionOf(state.value.active).name;
  const layout = computed(() => {
    const name = activeName();
    return resolveLayout(state.value.layouts[name] ?? definitionOf(name), options.panels);
  });
  const now = options.now ?? (() => Date.now());
  let lastWrite = -Infinity;
  let pending = false;
  let cancelTimer: (() => void) | null = null;

  const write = () => {
    cancelTimer?.();
    cancelTimer = null;
    if (!pending) return;
    pending = false;
    lastWrite = now();
    // A newer editor's state stays untouched: this session keeps its changes in memory.
    if (read.writable) writeWorkspaceState(options.storage, options.project, state.peek());
  };
  const changed = (next: WorkspaceState) => {
    state.value = next;
    pending = true;
    if (options.schedule === undefined) return write();
    if (cancelTimer !== null) return;
    const wait = Math.max(0, lastWrite + WORKSPACE_PERSIST_INTERVAL_MS - now());
    cancelTimer = options.schedule(write, wait);
  };
  const setLayout = (next: WorkspaceLayout) => {
    const current = state.peek();
    changed({ ...current, layouts: { ...current.layouts, [next.name]: next } });
  };

  const dispatch = (action: WorkspaceAction) => {
    const current = layout.peek();
    const next = applyWorkspaceAction(current, action);
    if (next !== current) setLayout(next);
  };

  return {
    state,
    definitions,
    layout,
    dispatch,
    activateLayout(name) {
      const found = definitions.find((definition) => definition.name === name);
      if (found === undefined || state.peek().active === name) return;
      changed({ ...state.peek(), active: name });
    },
    reset() {
      const current = state.peek();
      const { [activeName()]: _dropped, ...layouts } = current.layouts;
      changed({ ...current, layouts });
    },
    showPanel(panel, dock) {
      dispatch({ type: "show", panel, dock });
    },
    setTheme(theme) {
      if (state.peek().theme !== theme) changed({ ...state.peek(), theme });
    },
    toggleTheme(systemVariant) {
      const theme = state.peek().theme;
      const current = theme === "system" ? systemVariant : theme;
      changed({ ...state.peek(), theme: current === "dark" ? "light" : "dark" });
    },
    setSectionCollapsed(component, collapsed) {
      const current = state.peek();
      const without = current.collapsedSections.filter((name) => name !== component);
      const next = collapsed ? [...without, component] : without;
      if (sameList(next, current.collapsedSections)) return;
      changed({ ...current, collapsedSections: next });
    },
    setAssetsView(view) {
      const current = state.peek();
      const assets = {
        view: view.view ?? current.assets.view,
        tile: clampAssetTile(view.tile ?? current.assets.tile),
      };
      if (assets.view === current.assets.view && assets.tile === current.assets.tile) return;
      changed({ ...current, assets });
    },
    flush: write,
    dispose() {
      write();
    },
  };
}

/** True when both lists hold the same names in the same order. */
function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

/** The Studio Theme variant of a theme setting (`system` follows `prefers-color-scheme`). */
export function resolveStudioVariant(
  theme: WorkspaceTheme,
  prefersDark: boolean,
): "dark" | "light" {
  if (theme === "system") return prefersDark ? "dark" : "light";
  return theme;
}
