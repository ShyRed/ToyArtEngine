/**
 * Engine tool panels (M22 §12): the Dev Tools, the profiler, the Network panel and the console as
 * panels with one implementation each, mounted either in the editor's docks (Edit Mode, through
 * `EditorHost.toolPanels`) or in the Tool Dock (outside Edit Mode). {@link createToolPanelSet}
 * keeps every panel in at most one host: mounting it somewhere disposes the mount it had, and tells
 * that host.
 *
 * This module imports no Preact and no panel, so the engine's static graph (the Editor Host, the
 * dev keys) can name these types; the panels themselves load behind the literal dev gate.
 *
 * Internal module.
 *
 * @module
 */

/** The engine tool panels, as `EditorHost.toolPanels` names them (M22 §12.1). */
export type ToolPanelName = "devTools" | "profiler" | "network" | "console";

/** Every tool panel in Tool Dock tab order. */
export const TOOL_PANEL_NAMES: readonly ToolPanelName[] = [
  "devTools",
  "profiler",
  "network",
  "console",
];

/** A mounted panel's handle. */
export interface ToolPanelMount {
  dispose(): void;
}

/**
 * An engine tool panel as the Editor Host hands it over (the engine twin of the editor's
 * `HostToolPanel`, M22 §12.1).
 */
export interface HostToolPanel {
  readonly name: ToolPanelName;
  /** Localized title (tab and palette command). */
  readonly title: string;
  /** An `IconName` of the icon sprite. */
  readonly icon: string;
  /** Shortcut binding (`@toyart/input`: "F2", "Backquote"); tooltips show its `shortcutLabel`. */
  readonly hotkey: string;
  /** Mounts the panel into `element` (Studio-themed DOM); returns its disposer. */
  mount(element: HTMLElement): ToolPanelMount;
}

/** One panel's definition: what it is and how its content renders into an element. */
export interface ToolPanelDefinition {
  readonly name: ToolPanelName;
  /** Called when the title is read, so it follows the locale. */
  title(): string;
  readonly icon: string;
  readonly hotkey: string;
  /** Renders the content into `element`; returns the cleanup (unmount, listeners). */
  render(element: HTMLElement): () => void;
}

/** The panels of one Game, each mounted in at most one host. */
export interface ToolPanelSet {
  /** The panels as hosts mount them (the Editor Host's `toolPanels`). */
  readonly panels: readonly HostToolPanel[];
  /** The panel called `name`. */
  get(name: ToolPanelName): HostToolPanel;
  /** The element `name` is mounted in now, or null. */
  mountedIn(name: ToolPanelName): HTMLElement | null;
  /**
   * Calls `listener(name, element)` when a panel's mount in `element` is disposed because another
   * host mounted it (not when its own host disposed it); returns the unsubscribe.
   */
  onEvicted(listener: (name: ToolPanelName, element: HTMLElement) => void): () => void;
  /** Disposes every mount. */
  dispose(): void;
}

/** The single-host panel set over `definitions`. */
export function createToolPanelSet(definitions: readonly ToolPanelDefinition[]): ToolPanelSet {
  const mounts = new Map<ToolPanelName, { element: HTMLElement; cleanup: () => void }>();
  const evictedListeners = new Set<(name: ToolPanelName, element: HTMLElement) => void>();

  const unmount = (name: ToolPanelName) => {
    const current = mounts.get(name);
    if (current === undefined) return null;
    mounts.delete(name);
    current.cleanup();
    return current.element;
  };

  const panels = definitions.map((definition): HostToolPanel => ({
    name: definition.name,
    get title() {
      return definition.title();
    },
    icon: definition.icon,
    hotkey: definition.hotkey,
    mount(element) {
      const previous = mounts.get(definition.name)?.element ?? null;
      unmount(definition.name);
      if (previous !== null && previous !== element) {
        for (const listener of [...evictedListeners]) listener(definition.name, previous);
      }
      const cleanup = definition.render(element);
      const mount = { element, cleanup };
      mounts.set(definition.name, mount);
      return {
        dispose() {
          if (mounts.get(definition.name) === mount) unmount(definition.name);
        },
      };
    },
  }));

  return {
    panels,
    get(name) {
      const panel = panels.find((candidate) => candidate.name === name);
      if (panel === undefined) throw new Error(`no tool panel "${name}"`);
      return panel;
    },
    mountedIn: (name) => mounts.get(name)?.element ?? null,
    onEvicted(listener) {
      evictedListeners.add(listener);
      return () => void evictedListeners.delete(listener);
    },
    dispose() {
      for (const name of [...mounts.keys()]) unmount(name);
    },
  };
}
