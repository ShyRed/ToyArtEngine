/** @jsxImportSource preact */
/**
 * The built-in panels of stream B1 (M08 §9, §10.1), written with the same `EditorPanel` interface
 * extensions use: `hierarchy` in the left dock, `inspector` in the right dock.
 *
 * @module
 */

import type { EditorPanel } from "../extensions/define_extension.ts";
import { HierarchyPanel } from "../hierarchy/hierarchy_panel.tsx";
import { InspectorPanel } from "../inspector/inspector_panel.tsx";

/** B1's panels. */
export function builtInPanels(): EditorPanel[] {
  return [
    {
      name: "hierarchy",
      title: "Hierarchy",
      dock: "left",
      render: (context) => <HierarchyPanel context={context} />,
    },
    {
      name: "inspector",
      title: "Inspector",
      dock: "right",
      render: (context) => <InspectorPanel context={context} />,
    },
  ];
}
