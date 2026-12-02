/** @jsxImportSource preact */
/**
 * The gizmo SVG (EDT-04, M08 §7, ADR 0064): one `<svg>` in the editor layer drawing the current
 * layout (axes red/green/blue, the hovered handle in the accent colour), extension gizmos of the
 * selected Entity's Components, the active tool's overlay (the Kit brush's hover cell) and the
 * box-select rectangle. Handles carry `data-editor-gizmo`.
 * The view takes no pointer events; the viewport input hit-tests the same layout.
 *
 * @module
 */

import type { VNode } from "preact";
import { entityByUid } from "../commands/entity_values.ts";
import type { SessionInternals } from "../session/editor_state.ts";
import { currentGizmoLayout } from "./current_gizmo.ts";
import { AXIS_COLORS, EDITOR_ACCENT } from "./snapping.ts";

/** The gizmo layer. */
export function GizmoView({ internals }: { readonly internals: SessionInternals }): VNode | null {
  const { ui, session, host } = internals;
  void internals.changes.value; // redraw after each command (the pivot moved)
  void internals.camera.view.value; // and after each camera move
  if (session.mode.value !== "edit") return null;
  const layout = currentGizmoLayout(internals);
  const hovered = ui.hoveredHandle.value;
  const box = ui.boxSelect.value;
  const primary = session.selection.primary.value;
  const entity = primary === null ? undefined : entityByUid(host.world, primary);
  const extensionGizmos = entity === undefined
    ? []
    : internals.extensions.gizmos.filter((gizmo) => Object.hasOwn(entity, gizmo.component));
  const activeTool = ui.extensionTool.value === null
    ? undefined
    : internals.extensions.tools.find((tool) => tool.name === ui.extensionTool.value);
  return (
    <svg class="tae-gizmos" aria-hidden="true">
      {layout?.handles.map((handle) => {
        const color = handle.id === hovered
          ? EDITOR_ACCENT
          : handle.axis === "plane"
          ? "#d0d4da"
          : AXIS_COLORS[handle.axis];
        if (handle.points.length === 1) {
          const { x, y } = handle.points[0];
          return (
            <rect
              key={handle.id}
              data-editor-gizmo={handle.id}
              x={x - 6}
              y={y - 6}
              width={12}
              height={12}
              fill={color}
              fill-opacity={0.6}
              stroke={color}
            />
          );
        }
        const points = handle.points.map((point) => `${point.x},${point.y}`).join(" ");
        const end = handle.points[handle.points.length - 1];
        return (
          <g key={handle.id} data-editor-gizmo={handle.id}>
            <polyline points={points} fill="none" stroke={color} stroke-width={3} />
            {handle.tool === "move"
              ? <circle cx={end.x} cy={end.y} r={5} fill={color} />
              : handle.tool === "scale"
              ? <rect x={end.x - 5} y={end.y - 5} width={10} height={10} fill={color} />
              : null}
          </g>
        );
      })}
      {primary === null
        ? null
        : extensionGizmos.map((gizmo) => (
          <g key={gizmo.name} data-editor-gizmo={gizmo.name}>
            {gizmo.render({ uid: primary, context: internals.context })}
          </g>
        ))}
      {activeTool?.overlay === undefined ? null : (
        <g data-editor-gizmo={`tool.${activeTool.name}`}>
          {activeTool.overlay(internals.context)}
        </g>
      )}
      {box === null ? null : (
        <rect
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          fill="rgba(255,176,32,0.12)"
          stroke={EDITOR_ACCENT}
          stroke-dasharray="4 3"
        />
      )}
    </svg>
  );
}
