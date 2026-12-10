/**
 * One gizmo drag (EDT-04, M08 §7) as a pure controller: `startGizmoDrag` opens a gesture,
 * `move(ray)` writes the transforms for the pointer's current ray (each write replaces the
 * previous one inside the gesture), `end()` makes it one undo step and `cancel()` (Esc) restores.
 *
 * All selected Entities move by the primary's delta and rotate and scale about the pivot (the
 * primary's position). Children of selected parents are not moved twice. An Entity with `parent`
 * gets its local offsets written, because the hierarchy derives its transform.
 *
 * @module
 */

import {
  type Entity,
  type Perspective,
  type Quat,
  quat,
  type Vec3,
  type World,
} from "@toyart/core";
import type { CommandStack, EditorCommand } from "../commands/command.ts";
import { commandLabels } from "../commands/command_labels.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { setFieldCommand } from "../commands/field_commands.ts";
import {
  type Axis,
  axisDragDistance,
  axisVector,
  planeDragDelta,
  type Ray,
  ringDragAngle,
  snap,
} from "./gizmo_math.ts";
import { MOVE_SNAP_M, ROTATE_SNAP_DEG, SCALE_SNAP } from "./snapping.ts";

/** The tools of §7. */
export type GizmoTool = "select" | "move" | "rotate" | "scale";

/** The grabbed handle: an axis of a tool, or the centre (move on the editing plane). */
export type GizmoHandle =
  | { readonly tool: "move" | "rotate" | "scale"; readonly axis: Axis }
  | { readonly tool: "move"; readonly axis: "plane" };

/** What a drag needs to know. */
export interface GizmoDragOptions {
  readonly world: World;
  readonly commands: CommandStack;
  /** Selected Stable IDs; the last is the primary (pivot). */
  readonly uids: readonly string[];
  readonly handle: GizmoHandle;
  /** Ray under the pointer at pointerdown. */
  readonly ray: Ray;
  readonly perspective: Perspective;
  /** "local": axes follow the primary's rotation. Default "world". */
  readonly space?: "world" | "local";
  /** Z of the editing plane for side-scroller centre drags (the active layer's depth). */
  readonly layerDepth?: number;
  /** World length of one handle (scale drags divide by it). Default 1. */
  readonly handleLength?: number;
  /** Since M22 (§8.1): multiplies every snapping step (the viewport toolbar's step menu). Default 1. */
  readonly snapScale?: number;
}

/** A running drag. */
export interface GizmoDrag {
  /** Applies the drag for the pointer's current ray; `snapping` false while Ctrl is held. */
  move(ray: Ray, snapping: boolean): void;
  end(): void;
  cancel(): void;
}

/** A start pose. */
interface Pose {
  readonly uid: string;
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly scale: Vec3;
}

const identity = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

/** Rotates `v` by `q`. */
function rotate(v: Vec3, q: Quat): Vec3 {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

/** The uids whose ancestors are not selected too (they move with their parent). */
function topLevel(world: World, uids: readonly string[]): string[] {
  const selected = new Set(
    uids.map((uid) => entityByUid(world, uid)?.id).filter((id) => id !== undefined),
  );
  return uids.filter((uid) => {
    let entity = entityByUid(world, uid);
    const seen = new Set<number>();
    while (entity?.parent?.entity != null && !seen.has(entity.id)) {
      seen.add(entity.id);
      const parent: Entity | undefined = world.get(entity.parent.entity);
      if (parent === undefined) break;
      if (selected.has(parent.id)) return false;
      entity = parent;
    }
    return true;
  });
}

/**
 * Commands writing a world-space pose: to `transform`, or to the local offsets in `parent` when
 * the Entity has one.
 */
export function poseCommands(
  world: World,
  uid: string,
  pose: { readonly position?: Vec3; readonly rotation?: Quat; readonly scale?: Vec3 },
): EditorCommand[] {
  const entity = entityByUid(world, uid);
  const parentEntity = entity?.parent?.entity == null ? undefined : world.get(entity.parent.entity);
  const p = parentEntity?.transform;
  const commands: EditorCommand[] = [];
  if (entity?.parent === undefined || p === undefined) {
    if (pose.position) commands.push(setFieldCommand(uid, "transform", "position", pose.position));
    if (pose.rotation) commands.push(setFieldCommand(uid, "transform", "rotation", pose.rotation));
    if (pose.scale) commands.push(setFieldCommand(uid, "transform", "scale", pose.scale));
    return commands;
  }
  const inverse = quat.conjugate(identity(), p.rotation);
  const safe = (v: number) => (v === 0 ? 1 : v);
  if (pose.position) {
    const local = rotate({
      x: pose.position.x - p.position.x,
      y: pose.position.y - p.position.y,
      z: pose.position.z - p.position.z,
    }, inverse);
    commands.push(setFieldCommand(uid, "parent", "position", {
      x: local.x / safe(p.scale.x),
      y: local.y / safe(p.scale.y),
      z: local.z / safe(p.scale.z),
    }));
  }
  if (pose.rotation) {
    const local = quat.normalize(identity(), quat.multiply(identity(), inverse, pose.rotation));
    commands.push(setFieldCommand(uid, "parent", "rotation", local));
  }
  if (pose.scale) {
    commands.push(setFieldCommand(uid, "parent", "scale", {
      x: pose.scale.x / safe(p.scale.x),
      y: pose.scale.y / safe(p.scale.y),
      z: pose.scale.z / safe(p.scale.z),
    }));
  }
  return commands;
}

/** Starts a drag: opens the gesture and records the start poses. */
export function startGizmoDrag(options: GizmoDragOptions): GizmoDrag {
  const { world, commands, handle } = options;
  const uids = topLevel(world, options.uids);
  const poses: Pose[] = [];
  for (const uid of uids) {
    const transform = entityByUid(world, uid)?.transform;
    if (transform === undefined) continue;
    poses.push({
      uid,
      position: { ...transform.position },
      rotation: { ...transform.rotation },
      scale: { ...transform.scale },
    });
  }
  const primaryUid = options.uids[options.uids.length - 1];
  const primary = poses.find((pose) => pose.uid === primaryUid) ?? poses[poses.length - 1];
  const label = commandLabels.transform(handle.tool, poses.length);
  const gesture = commands.beginGesture(label);
  const space = options.space ?? "world";
  const axisOf = (axis: Axis) =>
    space === "local" && primary !== undefined
      ? rotate(axisVector(axis), primary.rotation)
      : axisVector(axis);

  const apply = (ray: Ray, snapping: boolean) => {
    if (primary === undefined) return;
    const pivot = primary.position;
    const step: EditorCommand[] = [];
    if (handle.tool === "move") {
      const delta = moveDelta(handle.axis, ray, snapping, primary, axisOf, options);
      if (delta === null) return;
      for (const pose of poses) {
        step.push(...poseCommands(world, pose.uid, {
          position: {
            x: pose.position.x + delta.x,
            y: pose.position.y + delta.y,
            z: pose.position.z + delta.z,
          },
        }));
      }
    } else if (handle.tool === "rotate") {
      const axis = axisOf(handle.axis);
      let angle = ringDragAngle(options.ray, ray, pivot, axis);
      if (snapping) angle = snap(angle, ROTATE_SNAP_DEG * (options.snapScale ?? 1));
      const turn = quat.fromAxisAngle(identity(), axis, angle * Math.PI / 180);
      for (const pose of poses) {
        const offset = rotate({
          x: pose.position.x - pivot.x,
          y: pose.position.y - pivot.y,
          z: pose.position.z - pivot.z,
        }, turn);
        step.push(...poseCommands(world, pose.uid, {
          position: { x: pivot.x + offset.x, y: pivot.y + offset.y, z: pivot.z + offset.z },
          rotation: quat.normalize(identity(), quat.multiply(identity(), turn, pose.rotation)),
        }));
      }
    } else if (handle.tool === "scale") {
      const axis = axisVector(handle.axis);
      const distance = axisDragDistance(options.ray, ray, pivot, axisOf(handle.axis));
      let factor = 1 + distance / (options.handleLength ?? 1);
      if (snapping) factor = snap(factor, SCALE_SNAP * (options.snapScale ?? 1));
      for (const pose of poses) {
        const scaleAxis = (value: number, on: number) => (on === 1 ? value * factor : value);
        step.push(...poseCommands(world, pose.uid, {
          position: {
            x: pivot.x + scaleAxis(pose.position.x - pivot.x, axis.x),
            y: pivot.y + scaleAxis(pose.position.y - pivot.y, axis.y),
            z: pivot.z + scaleAxis(pose.position.z - pivot.z, axis.z),
          },
          scale: {
            x: scaleAxis(pose.scale.x, axis.x),
            y: scaleAxis(pose.scale.y, axis.y),
            z: scaleAxis(pose.scale.z, axis.z),
          },
        }));
      }
    }
    for (const command of step) commands.run(command);
  };

  return {
    move: apply,
    end: () => gesture.end(),
    cancel: () => gesture.cancel(),
  };
}

/** The (snapped) move delta of the primary for the pointer's ray, or null when parallel. */
function moveDelta(
  axis: Axis | "plane",
  ray: Ray,
  snapping: boolean,
  primary: Pose,
  axisOf: (axis: Axis) => Vec3,
  options: GizmoDragOptions,
): Vec3 | null {
  const start = primary.position;
  if (axis !== "plane") {
    const direction = axisOf(axis);
    const distance = axisDragDistance(options.ray, ray, start, direction);
    const local = options.space === "local";
    if (local) {
      const d = snapping ? snap(distance, MOVE_SNAP_M * (options.snapScale ?? 1)) : distance;
      return { x: direction.x * d, y: direction.y * d, z: direction.z * d };
    }
    const target = start[axis] + distance;
    const value = snapping ? snap(target, MOVE_SNAP_M * (options.snapScale ?? 1)) : target;
    return { ...{ x: 0, y: 0, z: 0 }, [axis]: value - start[axis] };
  }
  const side = options.perspective === "sideScroller";
  const point = side ? { x: start.x, y: start.y, z: options.layerDepth ?? start.z } : start;
  const normal = side ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
  const delta = planeDragDelta(options.ray, ray, point, normal);
  if (delta === null) return null;
  const snapped = (key: Axis) => {
    const target = start[key] + delta[key];
    return (snapping ? snap(target, MOVE_SNAP_M * (options.snapScale ?? 1)) : target) - start[key];
  };
  return side
    ? { x: snapped("x"), y: snapped("y"), z: 0 }
    : { x: snapped("x"), y: 0, z: snapped("z") };
}
