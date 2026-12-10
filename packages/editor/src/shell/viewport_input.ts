/**
 * Viewport pointer input in Edit Mode (M08 §6.2, §7, §8.2): camera drags, gizmo drags (one
 * gesture each; Esc cancels), click and box selection through render's picking, and the active
 * extension tool. Gizmo handles are hit-tested here from the computed layout, so the SVG view
 * stays `pointer-events: none` and the canvas keeps every event.
 *
 * A tool stroke (the Kit brush's one undo step per stroke) captures the pointer and always ends:
 * on pointerup, pointercancel or lost capture, on Esc, and when the session leaves Edit Mode, so a
 * release over a panel or outside the window never leaves its gesture open.
 *
 * @module
 */

import { effect, untracked } from "@preact/signals";
import { entityByUid } from "../commands/entity_values.ts";
import type { EditorPointerEvent, EditorTool } from "../extensions/define_extension.ts";
import { currentGizmoLayout } from "../gizmos/current_gizmo.ts";
import { type GizmoDrag, startGizmoDrag } from "../gizmos/gizmo_drag.ts";
import { hitHandle } from "../gizmos/gizmo_layout.ts";
import type { Ray } from "../gizmos/gizmo_math.ts";
import { snapActive } from "../gizmos/snapping.ts";
import type { MutableRay } from "../host.ts";
import { applyClick, clickMode, selectableUid } from "../selection/selection.ts";
import type { SessionInternals } from "../session/editor_state.ts";

/** Pointer travel (px) below which a left press is a click, not a box. */
const CLICK_SLOP_PX = 4;

/** Installs the canvas listeners; returns their removal. */
export function installViewportInput(
  internals: SessionInternals,
  canvas: HTMLElement,
): ViewportInput {
  const { host, session, ui, camera } = internals;
  const scratch: MutableRay = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  const rayAt = (x: number, y: number): Ray | null =>
    host.renderer.screenRay?.(x, y, scratch) === true
      ? { origin: { ...scratch.origin }, direction: { ...scratch.direction } }
      : null;
  let gizmo: GizmoDrag | null = null;
  let press:
    | { x: number; y: number; shift: boolean; ctrl: boolean; meta: boolean; alt: boolean }
    | null = null;
  let cameraDrag = false;
  /** The tool stroke in progress (pointer down until up, cancel or lost capture). */
  let toolStroke: { tool: EditorTool; pointerId: number; last: EditorPointerEvent } | null = null;

  const local = (event: PointerEvent | WheelEvent) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const editorEvent = (event: PointerEvent, x: number, y: number): EditorPointerEvent => ({
    x,
    y,
    buttons: event.buttons,
    shiftKey: event.shiftKey,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
  });
  const extensionTool = () =>
    ui.extensionTool.value === null
      ? undefined
      : internals.extensions.tools.find((tool) => tool.name === ui.extensionTool.value);
  const editing = () => session.mode.value === "edit";

  const onDown = (event: PointerEvent) => {
    if (!editing()) return;
    const { x, y } = local(event);
    const toolTakesAlt = event.button === 0 && extensionTool()?.capturesAltDrag === true;
    if (
      !toolTakesAlt && camera.pointerDown({ x, y, button: event.button, altKey: event.altKey })
    ) {
      cameraDrag = true;
      canvas.setPointerCapture?.(event.pointerId);
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    const tool = extensionTool();
    if (tool !== undefined) {
      const down = editorEvent(event, x, y);
      tool.onPointerDown?.(down, internals.context);
      toolStroke = { tool, pointerId: event.pointerId, last: down };
      canvas.setPointerCapture?.(event.pointerId);
      event.preventDefault();
      return;
    }
    const layout = currentGizmoLayout(internals);
    const handle = layout === null ? null : hitHandle(layout, { x, y });
    const ray = rayAt(x, y);
    if (handle !== null && ray !== null && layout !== null) {
      gizmo = startGizmoDrag({
        world: host.world,
        commands: session.commands,
        uids: session.selection.uids.value,
        handle: handle.axis === "plane"
          ? { tool: "move", axis: "plane" }
          : { tool: handle.tool, axis: handle.axis },
        ray,
        perspective: internals.perspective(),
        space: ui.space.value,
        snapScale: ui.snapScale.value,
        layerDepth: ui.layerDepth.value,
        handleLength: layout.handleLength,
      });
      canvas.setPointerCapture?.(event.pointerId);
      return;
    }
    press = {
      x,
      y,
      shift: event.shiftKey,
      ctrl: event.ctrlKey,
      meta: event.metaKey,
      alt: event.altKey,
    };
  };

  const onMove = (event: PointerEvent) => {
    const { x, y } = local(event);
    if (cameraDrag) {
      camera.pointerMove({ x, y, button: event.button, altKey: event.altKey });
      return;
    }
    if (!editing()) return;
    const tool = extensionTool();
    if (tool !== undefined) {
      const moved = editorEvent(event, x, y);
      if (toolStroke !== null && toolStroke.pointerId === event.pointerId) toolStroke.last = moved;
      tool.onPointerMove?.(moved, internals.context);
      return;
    }
    if (gizmo !== null) {
      const ray = rayAt(x, y);
      if (ray !== null) gizmo.move(ray, snapActive(ui.snap.value, event.ctrlKey));
      return;
    }
    if (press !== null) {
      const width = x - press.x;
      const height = y - press.y;
      if (Math.hypot(width, height) > CLICK_SLOP_PX) {
        ui.boxSelect.value = {
          x: Math.min(press.x, x),
          y: Math.min(press.y, y),
          width: Math.abs(width),
          height: Math.abs(height),
        };
      }
      return;
    }
    const layout = currentGizmoLayout(internals);
    ui.hoveredHandle.value = layout === null ? null : hitHandle(layout, { x, y })?.id ?? null;
  };

  /** Ends the running tool stroke (its gesture becomes one undo step); true when there was one. */
  const endToolStroke = (up?: EditorPointerEvent): boolean => {
    if (toolStroke === null) return false;
    const { tool, last } = toolStroke;
    toolStroke = null;
    tool.onPointerUp?.(up ?? { ...last, buttons: 0 }, internals.context);
    return true;
  };

  const onUp = (event: PointerEvent) => {
    const { x, y } = local(event);
    if (cameraDrag) {
      cameraDrag = false;
      camera.pointerUp();
      return;
    }
    // Before the tool lookup: the stroke ends even when the tool or mode changed mid-stroke.
    if (toolStroke !== null && toolStroke.pointerId === event.pointerId) {
      endToolStroke(editorEvent(event, x, y));
      return;
    }
    const tool = extensionTool();
    if (tool !== undefined && editing()) {
      tool.onPointerUp?.(editorEvent(event, x, y), internals.context);
      return;
    }
    if (gizmo !== null) {
      gizmo.end();
      gizmo = null;
      return;
    }
    if (press === null) return;
    const start = press;
    press = null;
    const box = ui.boxSelect.value;
    ui.boxSelect.value = null;
    const mode = clickMode({ shiftKey: start.shift, ctrlKey: start.ctrl, metaKey: start.meta });
    if (box !== null) {
      const hits = host.renderer.pickRect?.(box) ?? [];
      const uids = hits
        .map((hit) => host.world.get(hit.id as never))
        .map((entity) => (entity === undefined ? null : selectableUid(entity, start.alt)))
        .filter((uid): uid is string => uid !== null);
      if (mode === "add" || mode === "toggle") session.selection.add(uids);
      else session.selection.set(uids);
      return;
    }
    const hit = host.renderer.pick?.(x, y) ?? null;
    const entity = hit === null ? undefined : host.world.get(hit.entity.id as never);
    const uid = entity === undefined ? null : selectableUid(entity, start.alt);
    applyClick(session.selection, uid !== null && entityByUid(host.world, uid) ? uid : null, mode);
  };

  /** Pointer cancelled or capture lost (released outside the window, a panel took it). */
  const onPointerLost = (event: PointerEvent) => {
    if (cameraDrag) {
      cameraDrag = false;
      camera.pointerUp();
    }
    if (toolStroke !== null && toolStroke.pointerId === event.pointerId) endToolStroke();
    if (gizmo !== null) {
      if (event.type === "pointercancel") gizmo.cancel();
      else gizmo.end();
      gizmo = null;
    }
  };

  const onWheel = (event: WheelEvent) => {
    if (!editing()) return;
    const { x, y } = local(event);
    camera.wheel(-Math.sign(event.deltaY), x, y);
    event.preventDefault();
  };
  const onContextMenu = (event: Event) => {
    if (editing()) event.preventDefault();
  };

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onPointerLost);
  canvas.addEventListener("lostpointercapture", onPointerLost);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);
  const stopModeWatch = effect(() => {
    if (session.mode.value !== "edit") untracked(() => endToolStroke());
  });
  return {
    cancelDrag() {
      if (endToolStroke()) return true;
      if (gizmo === null && press === null) return false;
      gizmo?.cancel();
      gizmo = null;
      press = null;
      ui.boxSelect.value = null;
      return true;
    },
    dispose() {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onPointerLost);
      canvas.removeEventListener("lostpointercapture", onPointerLost);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      stopModeWatch();
      endToolStroke();
    },
  };
}

/** The installed viewport input. */
export interface ViewportInput {
  /**
   * Ends a running tool stroke (kept as one undo step), or cancels a running gizmo drag or box
   * (Esc); true when there was one.
   */
  cancelDrag(): boolean;
  dispose(): void;
}
