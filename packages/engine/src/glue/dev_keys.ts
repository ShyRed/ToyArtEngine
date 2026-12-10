/**
 * The dev hotkeys of the engine tool panels (M05 §15.2, M22 §12.3): Backquote (console), F2 (Dev
 * Tools), Shift+F2 (Network) and F3 (profiler). Outside Edit Mode (editor never opened, closed,
 * or a Test Run) they toggle the panel in the Tool Dock; in Edit Mode they are the editor's (it
 * opens the panels in its docks), so this listener leaves the event alone there and nothing
 * toggles twice. F4 (physics debug view) belongs to `dev/debug_overlay.ts`.
 *
 * Everything sits behind the literal dev gate: a plain production build keeps none of it, and the
 * panels with the Tool Dock load with one dynamic import on the first key, on `game.debug.overlay
 * = true`, on the first Editor Host (its `toolPanels`), or at start when the Project has a stored
 * Tool Dock.
 *
 * Internal module: the browser Game handle calls {@link installDevKeys} when resolved `debug` is
 * true.
 *
 * @module
 */

import { getLogger, type World } from "@toyart/core";
import type { DebugOverlay } from "../dev/debug_overlay.ts";
import type { DevPanels, DevPanelsHost, DevPanelsModule } from "../dev/dev_panels_host.ts";
import type { HostToolPanel, ToolPanelName } from "../dev/tool_panel.ts";

/** Event listener registration, as on `window`. */
export interface DevKeyTarget {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

/** What {@link installDevKeys} needs besides the panels' host. */
export interface DevKeysOptions {
  /** Where the keys are heard: the container's window. */
  readonly keyboard: DevKeyTarget;
  /** The panels' host, built when the panels first load (the dev layer exists by then). */
  readonly host: () => DevPanelsHost;
  /** True in Edit Mode: the keys are the editor's then. */
  readonly editing: () => boolean;
  /** The profiler switch: turning it on loads the panels (they show the profiler). */
  readonly overlay?: Pick<DebugOverlay, "visible" | "onVisibleChange">;
  /** True when the Project has a stored Tool Dock: the panels load at once to restore it. */
  readonly restore?: () => boolean;
  /** Tests only: replaces the gated dynamic import of the panels module. */
  readonly load?: () => Promise<DevPanelsModule | null>;
}

/** The installed dev keys of one Game. */
export interface DevKeys {
  /** The panels once loaded (null before). */
  readonly panels: DevPanels | null;
  /**
   * The engine tool panels for the Editor Host (`EditorHost.toolPanels`), loading them when
   * needed; empty in a build without dev tools.
   */
  toolPanels(): Promise<readonly HostToolPanel[]>;
  /** Removes the listener, releases the reserved keys and disposes the panels. */
  dispose(): void;
}

const log = getLogger("engine");

/**
 * The tool panel a dev hotkey names, or null for any other key: Backquote, F2, Shift+F2, F3
 * (without Ctrl, Alt or Meta).
 */
export function devHotkeyPanel(
  event: {
    readonly code?: string;
    readonly shiftKey?: boolean;
    readonly ctrlKey?: boolean;
    readonly altKey?: boolean;
    readonly metaKey?: boolean;
  },
): ToolPanelName | null {
  if (event.ctrlKey === true || event.altKey === true || event.metaKey === true) return null;
  switch (event.code) {
    case "Backquote":
      return "console";
    case "F2":
      return event.shiftKey === true ? "network" : "devTools";
    case "F3":
      return "profiler";
    default:
      return null;
  }
}

/**
 * Loads the dev panels module. The import sits behind the literal dev gate of §15.2, so a plain
 * production build folds it away and emits no panel chunk.
 */
async function loadDevPanels(): Promise<DevPanelsModule | null> {
  // @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
  if (import.meta.env?.DEV !== false || import.meta.env?.VITE_TOYART_AUTOMATION === "true") {
    return await import("../dev/panels/mount_dev_panels.tsx");
  }
  return null;
}

/**
 * Installs the dev hotkeys on `options.keyboard` and reserves Backquote and F2 in
 * `input.bindings` (`devConsole`, `devTools`; F3 is reserved with the debug keys), behind the
 * literal dev gate of §15.2. The first press loads the panels; a key pressed again while they load
 * toggles once they are there.
 */
export function installDevKeys(world: World, options: DevKeysOptions): DevKeys {
  // @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
  if (import.meta.env?.DEV !== false || import.meta.env?.VITE_TOYART_AUTOMATION === "true") {
    const input = world.resource("input");
    const releases = [
      input.bindings.reserve("Backquote", "devConsole"),
      input.bindings.reserve("F2", "devTools"),
    ];
    let panels: DevPanels | null = null;
    let loading: Promise<DevPanels | null> | null = null;
    let disposed = false;
    const ensurePanels = (): Promise<DevPanels | null> => {
      loading ??= (options.load ?? loadDevPanels)().then((module) => {
        if (module === null || disposed) return null;
        panels = module.mountDevPanels(options.host());
        return panels;
      }).catch((error) => {
        log.error(
          `The dev panels failed to load: ${error instanceof Error ? error.message : error}`,
        );
        loading = null;
        return null;
      });
      return loading;
    };
    const onKeyDown = (event: Event) => {
      const key = event as KeyboardEvent;
      const name = devHotkeyPanel(key);
      if (name === null || options.editing()) return; // Edit Mode: the editor's docks
      key.preventDefault(); // no "`" typed into the console input, no browser F2/F3 action
      if (key.repeat) return;
      void ensurePanels().then((ready) => ready?.toggle(name));
    };
    options.keyboard.addEventListener("keydown", onKeyDown);
    const stopOverlay = options.overlay?.onVisibleChange((visible) => {
      if (visible) void ensurePanels(); // the panels show the profiler once mounted
    });
    if (options.overlay?.visible === true || options.restore?.() === true) void ensurePanels();
    return {
      get panels() {
        return panels;
      },
      toolPanels: () => ensurePanels().then((ready) => ready?.toolPanels ?? []),
      dispose() {
        if (disposed) return;
        disposed = true;
        options.keyboard.removeEventListener("keydown", onKeyDown);
        stopOverlay?.();
        for (let i = releases.length - 1; i >= 0; i--) releases[i]();
        panels?.dispose();
        panels = null;
      },
    };
  }
  return { panels: null, toolPanels: () => Promise.resolve([]), dispose() {} };
}
