/** @jsxImportSource preact */
/**
 * The editor shell (M08 §19): toolbar along the top, left/right/bottom docks with the panels,
 * the gizmo layer, the palette and dialogs. During a Test Run only the play bar shows.
 *
 * @module
 */

import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { GizmoView } from "../gizmos/gizmo_view.tsx";
import { PaletteDialog } from "../palette/palette_dialog.tsx";
import { ContentDialogs } from "../save/save_dialogs.tsx";
import type { SessionInternals } from "../session/editor_state.ts";
import { EditorDialog } from "./dialogs.tsx";
import { Dock } from "./dock.tsx";
import { browserStorage, type EditorLayout, readLayout, writeLayout } from "./layout_store.ts";
import { PlayBar, Toolbar } from "./toolbar.tsx";

/** The shell root (inside the `[data-toyart-editor]` element). */
export function EditorShell({ internals }: { readonly internals: SessionInternals }): VNode {
  const { ui, session } = internals;
  const layout = useSignal<EditorLayout>(readLayout(browserStorage()));
  const setLayout = (next: EditorLayout) => {
    layout.value = next;
    writeLayout(browserStorage(), next);
  };
  if (session.mode.value !== "edit") return <PlayBar internals={internals} />;
  const visible = { ...layout.value.panels, ...ui.panels.value };
  const panelsOf = (side: "left" | "right" | "bottom") =>
    internals.extensions.panels.filter((panel) =>
      panel.dock === side && visible[panel.name] !== false
    );
  const hide = (name: string) => {
    ui.panels.value = { ...ui.panels.value, [name]: false };
    setLayout({ ...layout.value, panels: { ...layout.value.panels, ...ui.panels.value } });
  };
  return (
    <>
      <GizmoView internals={internals} />
      <Toolbar internals={internals} />
      {(["left", "right", "bottom"] as const).map((side) => (
        <Dock
          key={side}
          side={side}
          panels={panelsOf(side)}
          layout={layout.value[side]}
          onLayout={(dock) => setLayout({ ...layout.value, [side]: dock })}
          onHide={hide}
          active={ui.activePanels.value[side] ?? null}
          onActivate={(name) => {
            ui.activePanels.value = { ...ui.activePanels.value, [side]: name };
          }}
          context={internals.context}
        />
      ))}
      <ContentDialogs context={internals.context} />
      {ui.paletteOpen.value ? <PaletteDialog internals={internals} /> : null}
      {ui.dialog.value === null
        ? null
        : <EditorDialog key={ui.dialog.value.title} request={ui.dialog.value} />}
    </>
  );
}
