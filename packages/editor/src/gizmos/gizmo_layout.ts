/**
 * Screen-space gizmo geometry (M08 §7, ADR 0064): projects the handles of the current tool around
 * the pivot through a projection function (the renderer's `projectPoint`), so the SVG view only
 * draws what this returns. Pure, testable without a DOM or a renderer.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { type Axis, axisVector } from "./gizmo_math.ts";
import { GIZMO_HANDLE_PX, GIZMO_RING_SEGMENTS } from "./snapping.ts";
import type { GizmoTool } from "./gizmo_drag.ts";

/** A projected point in CSS px, or null when behind the camera. */
export type Project = (point: Vec3) => { readonly x: number; readonly y: number } | null;

/** One drawable handle. */
export interface GizmoHandleShape {
  /** `data-editor-gizmo` value: "move-x", "move-plane", "rotate-y", "scale-z". */
  readonly id: string;
  readonly tool: "move" | "rotate" | "scale";
  readonly axis: Axis | "plane";
  /** Polyline points in CSS px (a line for move/scale, a closed ring for rotate). */
  readonly points: readonly { readonly x: number; readonly y: number }[];
}

/** The handles of one tool around a pivot. */
export interface GizmoLayout {
  readonly center: { readonly x: number; readonly y: number };
  /** World length that projects to {@link GIZMO_HANDLE_PX} (scale drags divide by it). */
  readonly handleLength: number;
  readonly handles: readonly GizmoHandleShape[];
}

/**
 * The layout of `tool`'s handles for `axes` around `pivot`, with `orient` turning a unit axis into
 * the world direction (local space). null when the pivot is behind the camera.
 */
export function gizmoLayout(
  tool: GizmoTool,
  pivot: Vec3,
  axes: readonly Axis[],
  project: Project,
  orient: (axis: Vec3) => Vec3 = (axis) => axis,
): GizmoLayout | null {
  if (tool === "select") return null;
  const center = project(pivot);
  if (center === null) return null;
  const at = (direction: Vec3, length: number): Vec3 => ({
    x: pivot.x + direction.x * length,
    y: pivot.y + direction.y * length,
    z: pivot.z + direction.z * length,
  });
  // Pixels per metre at the pivot, from the longest projected unit axis.
  let pxPerMetre = 0;
  for (const axis of ["x", "y", "z"] as const) {
    const end = project(at(orient(axisVector(axis)), 1));
    if (end !== null) {
      pxPerMetre = Math.max(pxPerMetre, Math.hypot(end.x - center.x, end.y - center.y));
    }
  }
  const handleLength = pxPerMetre > 0 ? GIZMO_HANDLE_PX / pxPerMetre : 1;
  const handles: GizmoHandleShape[] = [];
  for (const axis of axes) {
    const direction = orient(axisVector(axis));
    if (tool === "rotate") {
      const points = ringPoints(pivot, direction, handleLength * 0.8, project);
      if (points.length > 1) handles.push({ id: `rotate-${axis}`, tool, axis, points });
      continue;
    }
    const end = project(at(direction, handleLength));
    if (end === null) continue;
    handles.push({ id: `${tool}-${axis}`, tool, axis, points: [center, end] });
  }
  if (tool === "move") {
    handles.push({ id: "move-plane", tool, axis: "plane", points: [center] });
  }
  return { center, handleLength, handles };
}

/** A projected circle of {@link GIZMO_RING_SEGMENTS} segments around `normal`. */
function ringPoints(
  pivot: Vec3,
  normal: Vec3,
  radius: number,
  project: Project,
): { x: number; y: number }[] {
  // Two unit vectors spanning the ring's plane.
  const helper = Math.abs(normal.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const u = normalize(cross(normal, helper));
  const v = cross(normal, u);
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i <= GIZMO_RING_SEGMENTS; i++) {
    const angle = (i / GIZMO_RING_SEGMENTS) * Math.PI * 2;
    const c = Math.cos(angle) * radius;
    const s = Math.sin(angle) * radius;
    const point = project({
      x: pivot.x + u.x * c + v.x * s,
      y: pivot.y + u.y * c + v.y * s,
      z: pivot.z + u.z * c + v.z * s,
    });
    if (point !== null) points.push({ x: point.x, y: point.y });
  }
  return points;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / length, y: a.y / length, z: a.z / length };
}

/** Distance in px from `point` to the segment a-b. */
export function distanceToSegment(
  point: { readonly x: number; readonly y: number },
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0
    ? 0
    : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
}

/** The handle within `tolerance` px of `point` (closest first), or null. */
export function hitHandle(
  layout: GizmoLayout,
  point: { readonly x: number; readonly y: number },
  tolerance = 8,
): GizmoHandleShape | null {
  let best: GizmoHandleShape | null = null;
  let bestDistance = tolerance;
  for (const handle of layout.handles) {
    let distance: number;
    if (handle.points.length === 1) {
      distance = Math.hypot(point.x - handle.points[0].x, point.y - handle.points[0].y) - 4;
    } else {
      distance = Infinity;
      for (let i = 1; i < handle.points.length; i++) {
        distance = Math.min(
          distance,
          distanceToSegment(point, handle.points[i - 1], handle.points[i]),
        );
      }
    }
    if (distance <= bestDistance) {
      best = handle;
      bestDistance = distance;
    }
  }
  return best;
}
