/** @jsxImportSource preact */
/**
 * The collider size gizmo (EDT-17, M08 §15.2): square handles on a selected box, sphere or capsule
 * collider, drawn as SVG in the gizmo layer (an `EditorGizmo`, dogfooding §10.2). A drag is one
 * gesture of `setFieldCommand`s on `collider.shape` and `collider.offset.position`.
 *
 * @module
 */

import { commandLabels } from "../commands/command_labels.ts";
import type { Entity, Quat, Vec3 } from "@toyart/core";
import type { VNode } from "preact";
import { liveEntity } from "../prefab_editing/create_prefab.ts";
import { contentTools } from "../save/content_tools.ts";
import type { ContentContext, ContentGizmo } from "../save/seams.ts";
import {
  closestAlongLine,
  type ColliderHandle,
  colliderHandles,
  isSizedShape,
  resizeCollider,
  type SizedShape,
} from "./collider_handles.ts";

/** Handle square size in CSS px (TUNED). */
export const COLLIDER_HANDLE_PX = 10;

/** The collider data the gizmo reads (structural: the editor does not import physics values). */
interface ColliderData {
  readonly shape: { readonly kind: string };
  readonly offset: { readonly position: Vec3 };
}

/** The shape, offset and pose of an Entity's sized collider, or null. */
function sizedCollider(entity: Entity | undefined) {
  const collider = (entity as { readonly collider?: ColliderData } | undefined)?.collider;
  const transform = entity?.transform;
  if (collider === undefined || transform === undefined || !isSizedShape(collider.shape)) {
    return null;
  }
  const rotation: Quat = transform.rotation;
  return {
    shape: collider.shape as SizedShape,
    offset: collider.offset.position,
    pose: {
      position: transform.position,
      rotation,
      scale: transform.scale,
      offset: collider.offset.position,
    },
  };
}

/** The world ray under a pointer, or null before the first Frame. */
function rayAt(context: ContentContext, x: number, y: number) {
  const ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  return context.host.renderer.screenRay?.(x, y, ray) === true ? ray : null;
}

/** Starts a handle drag: one gesture until pointerup; Escape is handled by the gesture owner. */
function startDrag(
  event: PointerEvent,
  context: ContentContext,
  uid: string,
  handle: ColliderHandle,
): void {
  const target = event.currentTarget as Element;
  const canvas = target.closest("svg")?.getBoundingClientRect();
  const local = (pointer: PointerEvent) => ({
    x: pointer.clientX - (canvas?.left ?? 0),
    y: pointer.clientY - (canvas?.top ?? 0),
  });
  const start = sizedCollider(liveEntity(context.host.world, uid));
  const startRay = rayAt(context, local(event).x, local(event).y);
  if (start === null || startRay === null) return;
  const t0 = closestAlongLine(
    handle.position,
    handle.direction,
    startRay.origin,
    startRay.direction,
  );
  if (t0 === null) return;
  event.preventDefault();
  const gesture = context.session.commands.beginGesture(commandLabels.resizeCollider());
  const tools = contentTools();
  const move = (pointer: PointerEvent) => {
    const point = local(pointer);
    const ray = rayAt(context, point.x, point.y);
    const t = ray === null
      ? null
      : closestAlongLine(handle.position, handle.direction, ray.origin, ray.direction);
    if (t === null) return;
    const resized = resizeCollider(start.shape, start.offset, start.pose.scale, handle.id, t - t0);
    context.session.commands.run(tools.compositeCommand(commandLabels.resizeCollider(), [
      tools.setFieldCommand(uid, "collider", "shape", resized.shape),
      tools.setFieldCommand(uid, "collider", "offset.position", resized.offset),
    ]));
  };
  const up = () => {
    globalThis.removeEventListener("pointermove", move);
    globalThis.removeEventListener("pointerup", up);
    gesture.end();
  };
  globalThis.addEventListener("pointermove", move);
  globalThis.addEventListener("pointerup", up);
}

function ColliderHandles(props: { readonly uid: string; readonly context: ContentContext }): VNode {
  const { context, uid } = props;
  const collider = sizedCollider(liveEntity(context.host.world, uid));
  const project = context.host.renderer.projectPoint;
  if (collider === null || project === undefined) return <g />;
  const out = { x: 0, y: 0, depth: 0 };
  const half = COLLIDER_HANDLE_PX / 2;
  return (
    <g class="toyart-editor-collider-gizmo">
      {colliderHandles(collider.shape, collider.pose).map((handle) => {
        if (!project.call(context.host.renderer, handle.position, out)) return null;
        return (
          <rect
            key={handle.id}
            data-editor-gizmo={`collider-${handle.id}`}
            x={out.x - half}
            y={out.y - half}
            width={COLLIDER_HANDLE_PX}
            height={COLLIDER_HANDLE_PX}
            role="button"
            aria-label={`Resize collider (${handle.id})`}
            onPointerDown={(event) => startDrag(event, context, uid, handle)}
          />
        );
      })}
    </g>
  );
}

/** The collider size gizmo, shown for a selected Entity with a `collider`. */
export const COLLIDER_SIZE_GIZMO: ContentGizmo = {
  name: "colliderSize",
  component: "collider",
  render: (props) => <ColliderHandles uid={props.uid} context={props.context} />,
};
