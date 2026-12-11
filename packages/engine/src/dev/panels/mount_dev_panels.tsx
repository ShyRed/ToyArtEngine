/**
 * The lazy entry of the engine tool panels (M05 §15.2, DEV-13, DEV-20; M22 §12): builds the four
 * panels (Dev Tools, profiler, Network, console) as one single-host panel set and the Tool Dock in
 * the ui runtime's `dev` layer. Loaded only by the gated dynamic import in `glue/ui_wiring.ts`, so
 * neither Preact nor these panels reach a plain production build (`check:bundle` forbids this
 * chunk and the panel markers there).
 *
 * - **Hosts.** Outside Edit Mode the Tool Dock hosts the panels; in Edit Mode it is suspended and
 *   the editor docks them through `EditorHost.toolPanels` (`toolPanels` here). A panel is mounted
 *   in one host at a time (`tool_panel.ts`).
 * - **Profiler.** The profiler tab being open is `game.debug.overlay` (F3): either side follows
 *   the other.
 * - **Console.** While the console is the shown tab of the Tool Dock it holds the `blocked`
 *   Binding Context (the Game stops reacting), exits pointer lock as an engine-caused exit (no
 *   pause Screen opens) and returns focus to the element focused before it showed. The other
 *   panels push no context: they are mouse-driven and their native controls own their keys
 *   inside the dev layer (§8.7).
 *
 * @module
 */

import type { DevPanels, DevPanelsHost } from "../dev_panels_host.ts";
import { studioCss } from "../studio_seam.ts";
import { createToolDock } from "../tool_dock.ts";
import { TOOL_DOCK_CSS } from "../tool_dock_css.ts";
import {
  readToolDockState,
  studioVariantOf,
  toolDockStorageKey,
  workspaceStorageKey,
} from "../tool_dock_state.ts";
import { createToolPanelSet } from "../tool_panel.ts";
import { createConsoleState } from "./console_panel.tsx";
import { toolPanelDefinitions } from "./tool_panel_definitions.tsx";

/** The focusable part of an element remembered before the console showed. */
interface Refocusable {
  readonly isConnected?: boolean;
  readonly inert?: boolean;
  focus?(): void;
}

/** Reads `key` from storage; null when absent or when storage throws. */
function readStored(host: DevPanelsHost, key: string): string | null {
  try {
    return host.storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Builds the panels and the Tool Dock (restored from storage; empty: hidden). */
export function mountDevPanels(host: DevPanelsHost): DevPanels {
  const { game, overlay } = host;
  const document = game.ui.document;
  if (document === null) throw new Error("the dev panels need the Game's document");
  const t = (key: string, args?: Readonly<Record<string, string>>) =>
    game.ui.localization.t(key, args);

  // The Studio fonts load through `ui.fonts` with the Studio Theme (M22 §4.4).
  void game.ui.fonts.load(["ui", "mono"]);
  let closeConsole = () => {};
  const panels = createToolPanelSet(toolPanelDefinitions({
    game,
    overlay,
    stylePresets: host.stylePresets,
    consoleState: createConsoleState(),
    closeConsole: () => closeConsole(),
  }));
  const dock = createToolDock({
    layer: host.devLayer as unknown as HTMLElement,
    panels,
    initial: readToolDockState(readStored(host, toolDockStorageKey(host.project))),
    storage: host.storage,
    storageKey: toolDockStorageKey(host.project),
    variant: () =>
      studioVariantOf(readStored(host, workspaceStorageKey(host.project)), host.prefersLight()),
    t,
    css: studioCss() + TOOL_DOCK_CSS,
  });
  closeConsole = () => dock.close("console");

  // The console's Binding Context and focus follow "the console is the shown Tool Dock tab".
  // The focus to return to is read before a hotkey changes the dock (the console's input takes
  // focus while it mounts); a focus inside the dock is not returned to.
  let releaseBlocked: (() => void) | null = null;
  let focusBefore: Refocusable | null = null;
  let focusAtHotkey: Refocusable | null = null;
  const rememberFocus = () => {
    const active = document.activeElement ?? null;
    const insideDock = active !== null && dock.element.contains(active as unknown as Node);
    focusAtHotkey = insideDock ? null : active as Refocusable | null;
  };
  const syncConsole = () => {
    const shown = dock.isShown("console");
    if (shown && releaseBlocked === null) {
      focusBefore = focusAtHotkey;
      host.exitPointerLock();
      releaseBlocked = game.input.contexts.push("blocked", { reason: "devConsole" });
      return;
    }
    if (shown || releaseBlocked === null) return;
    releaseBlocked();
    releaseBlocked = null;
    const previous = focusBefore;
    focusBefore = null;
    if (previous !== null && previous.isConnected !== false && previous.inert !== true) {
      previous.focus?.();
    }
  };

  // The profiler tab is game.debug.overlay (F3 and the setter both end here).
  const syncOverlay = () => {
    overlay.visible = dock.state.open.includes("profiler");
  };
  const stopDock = dock.onChange(() => {
    syncOverlay();
    syncConsole();
  });
  const stopOverlay = overlay.onVisibleChange((visible) => {
    const open = dock.state.open.includes("profiler");
    if (visible && !open) dock.show("profiler");
    else if (!visible && open) dock.close("profiler");
  });
  if (overlay.visible && !dock.state.open.includes("profiler")) dock.show("profiler");
  else syncOverlay();

  // Edit Mode: the editor hosts the panels; the dock steps aside and comes back after.
  const followEditor = () => {
    dock.suspend(game.editor.mode === "edit");
    syncConsole();
  };
  const stopEditor = game.editor.onChange(followEditor);
  followEditor();

  return {
    get consoleOpen() {
      return dock.isShown("console");
    },
    get toolsOpen() {
      return dock.isShown("devTools");
    },
    toolPanels: panels.panels,
    toggle(name) {
      rememberFocus();
      dock.toggle(name);
    },
    toggleConsole() {
      rememberFocus();
      dock.toggle("console");
    },
    toggleTools() {
      rememberFocus();
      dock.toggle("devTools");
    },
    dispose() {
      stopEditor();
      stopOverlay();
      stopDock();
      dock.dispose();
      panels.dispose();
      releaseBlocked?.();
      releaseBlocked = null;
    },
  };
}
