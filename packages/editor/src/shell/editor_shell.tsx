/** @jsxImportSource preact */
/**
 * The editor shell (M08 §19, M22 §7, §8): the top toolbar, the docking workspace (left, right and
 * bottom docks of tab groups from the active Workspace Layout), the viewport toolbar, the status
 * bar, the gizmo layer, the palette and dialogs. During a Test Run only the play bar shows.
 *
 * @module
 */

import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useMemo } from "preact/hooks";
import { GizmoView } from "../gizmos/gizmo_view.tsx";
import { PaletteDialog } from "../palette/palette_dialog.tsx";
import { ContentDialogs } from "../save/save_dialogs.tsx";
import type { SessionInternals } from "../session/editor_state.ts";
import { BindingLabels } from "../ui/tooltip.tsx";
import { DOCK_SIDES, type WorkspaceLayout } from "../workspace/workspace_layout.ts";
import { sessionBindingLabels } from "./binding_labels.ts";
import { EditorDialog } from "./dialogs.tsx";
import { DockView } from "./dock_view.tsx";
import { StatusBar } from "./status_bar.tsx";
import type { TabDrag } from "./tab_drag.ts";
import { PlayBar, Toolbar } from "./toolbar.tsx";
import { ViewportToolbar } from "./viewport_toolbar.tsx";

/** TUNED: the height of a collapsed dock's header, in px (the viewport starts after it). */
const COLLAPSED_DOCK_PX = 28;

/** The px each dock takes from the viewport (CSS custom properties of the shell). */
export function dockInsets(layout: WorkspaceLayout): string {
  return DOCK_SIDES.map((side) => {
    const dock = layout.docks[side];
    const px = dock.groups.length === 0 ? 0 : dock.collapsed ? COLLAPSED_DOCK_PX : dock.size;
    return `--tae-dock-${side}:${px}px`;
  }).join(";");
}

/** The shell root (inside the `[data-toyart-editor]` element). */
export function EditorShell({ internals }: { readonly internals: SessionInternals }): VNode {
  const { ui, session, workspace } = internals;
  const drag = useSignal<TabDrag | null>(null);
  const bindingLabels = useMemo(() => sessionBindingLabels(internals), [internals]);
  if (session.mode.value !== "edit") {
    return (
      <BindingLabels.Provider value={bindingLabels}>
        <PlayBar internals={internals} />
      </BindingLabels.Provider>
    );
  }
  const outline = drag.value?.outline ?? null;
  return (
    <BindingLabels.Provider value={bindingLabels}>
      <div class="tae-shell" style={dockInsets(workspace.layout.value)}>
        <GizmoView internals={internals} />
        <Toolbar internals={internals} />
        <ViewportToolbar internals={internals} />
        {DOCK_SIDES.map((side) => (
          <DockView key={side} internals={internals} side={side} drag={drag} />
        ))}
        <StatusBar internals={internals} />
        {outline === null ? null : (
          <div
            class="tae-drop-preview"
            aria-hidden="true"
            style={`left:${outline.left}px;top:${outline.top}px;width:${outline.width}px;height:${outline.height}px`}
          />
        )}
        <ContentDialogs context={internals.context} />
        {ui.paletteOpen.value ? <PaletteDialog internals={internals} /> : null}
        {ui.dialog.value === null
          ? null
          : <EditorDialog key={ui.dialog.value.title} request={ui.dialog.value} />}
      </div>
    </BindingLabels.Provider>
  );
}
