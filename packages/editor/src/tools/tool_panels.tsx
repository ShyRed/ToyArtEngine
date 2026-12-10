/** @jsxImportSource preact */
/**
 * Engine tools in the editor shell (EDT-33, M22 §12.1, §12.3): each `EditorHost.toolPanels` entry
 * becomes an `EditorPanel` whose body the engine mounts, plus "Open <title>" palette commands and,
 * in Edit Mode, its hotkey (F2, F3, Backquote, Shift+F2): it opens the panel in the docks (its
 * group in the active layout, else the `debug` layout's group) and focuses it, and hides it when it
 * already is the active tab. The editor never imports the engine (invariant 7).
 *
 * @module
 */

import type { VNode } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { EditorPanel, PaletteCommand } from "../extensions/define_extension.ts";
import type { HostToolPanel } from "../host.ts";
import { asIconName } from "../ui/ui_imports.ts";
import { type SessionInternals, sessionInternals, showPanel } from "../session/editor_state.ts";
import { BUILT_IN_WORKSPACE_LAYOUTS } from "../workspace/built_in_layouts.ts";
import { type DockSide, findPanel } from "../workspace/workspace_layout.ts";

/** Home docks of the tool panels (where a closed one returns without a layout group). */
export const TOOL_PANEL_DOCKS: Readonly<Record<HostToolPanel["name"], DockSide>> = {
  devTools: "right",
  network: "right",
  profiler: "right",
  console: "bottom",
};

/** The panel body: an element the engine mounts the tool into while the tab is shown. */
function ToolPanelBody({ panel }: { readonly panel: HostToolPanel }): VNode {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (element.current === null) return;
    const mounted = panel.mount(element.current);
    return () => mounted.dispose();
  }, [panel]);
  return <div class="tae-tool-panel" data-editor-tool={panel.name} ref={element} />;
}

/** The host's tool panels as dockable editor panels. */
export function toolEditorPanels(toolPanels: readonly HostToolPanel[]): EditorPanel[] {
  return toolPanels.map((panel) => ({
    name: panel.name,
    title: panel.title,
    dock: TOOL_PANEL_DOCKS[panel.name],
    icon: asIconName(panel.icon),
    render: () => <ToolPanelBody panel={panel} />,
  }));
}

/** The command id that toggles a tool panel by its hotkey. */
export function toolToggleCommandId(name: HostToolPanel["name"]): string {
  return `editor.toggle${name[0].toUpperCase()}${name.slice(1)}`;
}

/** The dock a tool panel opens in: its group in the active layout, else the `debug` layout's. */
function dockFor(internals: SessionInternals, name: HostToolPanel["name"]): DockSide {
  const current = findPanel(internals.workspace.layout.peek(), name);
  if (current !== null) return current.side;
  const debug = BUILT_IN_WORKSPACE_LAYOUTS.find((layout) => layout.name === "debug");
  return (debug === undefined ? null : findPanel(debug, name))?.side ?? TOOL_PANEL_DOCKS[name];
}

/**
 * The hotkey behaviour (§12.3, Edit Mode): hides the panel when it is the active tab of an
 * expanded dock; otherwise shows it, active, and focuses it.
 */
export function toggleToolPanel(internals: SessionInternals, name: HostToolPanel["name"]): void {
  const { workspace } = internals;
  const found = findPanel(workspace.layout.peek(), name);
  const shown = found !== null && found.group.active === name &&
    !workspace.layout.peek().docks[found.side].collapsed;
  if (shown) {
    workspace.dispatch({ type: "close", panel: name });
    return;
  }
  workspace.showPanel(name, dockFor(internals, name));
  internals.ui.focusPanel.value = name;
}

/** "Open <title>" and the hotkey toggle of each tool panel. */
export function toolPanelCommands(toolPanels: readonly HostToolPanel[]): PaletteCommand[] {
  return toolPanels.flatMap((panel) => [
    {
      id: `editor.open${panel.name[0].toUpperCase()}${panel.name.slice(1)}`,
      title: `Open ${panel.title}`,
      run: (context) => showPanel(sessionInternals(context.session), panel.name, true),
    },
    {
      id: toolToggleCommandId(panel.name),
      title: `Toggle ${panel.title}`,
      shortcut: panel.hotkey,
      run: (context) => toggleToolPanel(sessionInternals(context.session), panel.name),
    },
  ]);
}
