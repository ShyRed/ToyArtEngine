/** @jsxImportSource preact */
/**
 * The built-in panels of stream B1 (M08 §9, §10.1), written with the same `EditorPanel` interface
 * extensions use: `hierarchy` in the left dock, `inspector` and (M22 §11) `history` in the right dock.
 *
 * @module
 */

import type { EditorPanel } from "../extensions/define_extension.ts";
import { HierarchyPanel } from "../hierarchy/hierarchy_panel.tsx";
import { InspectorPanel } from "../inspector/inspector_panel.tsx";
import { HISTORY_PANEL } from "../history/history_panel.tsx";

/** B1's panels. */
export function builtInPanels(): EditorPanel[] {
  return [
    {
      name: "hierarchy",
      title: "Hierarchy",
      dock: "left",
      icon: "list",
      render: (context) => <HierarchyPanel context={context} />,
    },
    {
      name: "inspector",
      title: "Inspector",
      dock: "right",
      icon: "sliders",
      render: (context) => <InspectorPanel context={context} />,
    },
    HISTORY_PANEL,
  ];
}
