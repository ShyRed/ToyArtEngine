/**
 * The gizmo of the current Selection and tool (M08 §7): the layout both the SVG view draws and
 * the viewport input hit-tests, from the primary's transform, the Perspective's axis lock, the
 * space and render's `projectPoint`.
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";
import { projectThroughView } from "../camera/camera_math.ts";
import { entityByUid } from "../commands/entity_values.ts";
import type { SessionInternals } from "../session/editor_state.ts";
import { gizmoAxesFor } from "./gizmo_math.ts";
import { type GizmoLayout, gizmoLayout, type Project } from "./gizmo_layout.ts";

/** Rotates `v` by the unit quaternion `q`. */
export function rotateByQuat(v: Vec3, q: Quat): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

/**
 * The projection the gizmos are drawn with. In Edit Mode render draws through the editor camera's
 * View Override, so the gizmos project through that view themselves (they follow a camera move in
 * the same Frame); otherwise render's `projectPoint` (null without the seam).
 */
export function rendererProjection(internals: SessionInternals): Project | null {
  const renderer = internals.host.renderer;
  const canvas = renderer.canvas;
  if (canvas !== null && internals.session.mode.value === "edit") {
    const view = internals.camera.view.value;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    return (point) => projectThroughView(view, point, width, height);
  }
  if (renderer.projectPoint === undefined) return null;
  const out = { x: 0, y: 0, depth: 0 };
  return (point) => (renderer.projectPoint!(point, out) ? { x: out.x, y: out.y } : null);
}

/** The gizmo layout for the current Selection and tool, or null (nothing to draw). */
export function currentGizmoLayout(internals: SessionInternals): GizmoLayout | null {
  const { session, host, ui } = internals;
  if (session.mode.value !== "edit" || ui.extensionTool.value !== null) return null;
  const uid = session.selection.primary.value;
  const transform = uid === null ? undefined : entityByUid(host.world, uid)?.transform;
  if (transform === undefined) return null;
  const project = rendererProjection(internals);
  if (project === null) return null;
  const tool = ui.tool.value;
  const axes = gizmoAxesFor(internals.perspective());
  const list = tool === "move" ? axes.move : tool === "rotate" ? axes.rotate : axes.scale;
  const rotation = transform.rotation;
  const orient = ui.space.value === "local"
    ? (axis: Vec3) => rotateByQuat(axis, rotation)
    : undefined;
  return gizmoLayout(tool, transform.position, list, project, orient);
}
