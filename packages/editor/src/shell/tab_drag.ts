/**
 * Tab dragging in the docking workspace (M22 §7.2): a pressed tab starts dragging after 4 px; the
 * element under the pointer decides the drop target (a tab strip, the split zones of a group, an
 * empty or collapsed dock); Esc cancels; the drop goes through the workspace reducer. The drop
 * preview is the outline in `drag.value.outline` (viewport px), drawn by the shell.
 *
 * @module
 */

import type { Signal } from "@preact/signals";
import {
  passedDragThreshold,
  type RectLike,
  splitPosition,
  tabInsertIndex,
} from "../workspace/drop_target.ts";
import type { DockSide } from "../workspace/workspace_layout.ts";
import type { DropTarget } from "../workspace/workspace_model.ts";
import type { WorkspaceController } from "../workspace/workspace_controller.ts";

/** A tab drag in progress. */
export interface TabDrag {
  readonly panel: string;
  readonly target: DropTarget | null;
  /** The drop preview, in viewport px. */
  readonly outline: RectLike | null;
}

/** The drop target under a point, with its preview rectangle. */
export function dropTargetAt(
  document: Document,
  x: number,
  y: number,
): { readonly target: DropTarget; readonly outline: RectLike } | null {
  const element = document.elementFromPoint(x, y);
  if (element === null) return null;
  const strip = element.closest<HTMLElement>("[data-drop-tabs]");
  if (strip !== null) {
    const tabs = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) =>
      tab.getBoundingClientRect()
    );
    return {
      target: { kind: "tabs", groupId: strip.dataset.dropTabs!, index: tabInsertIndex(tabs, x) },
      outline: strip.getBoundingClientRect(),
    };
  }
  const group = element.closest<HTMLElement>("[data-drop-group]");
  if (group !== null) {
    const side = group.dataset.dropSide as DockSide;
    const rect = group.getBoundingClientRect();
    const split = splitPosition(rect, x, y, side);
    const groupId = group.dataset.dropGroup!;
    if (split === null) {
      return { target: { kind: "tabs", groupId, index: Number.MAX_SAFE_INTEGER }, outline: rect };
    }
    const vertical = side !== "bottom";
    const half: RectLike = vertical
      ? {
        ...rect,
        height: rect.height / 2,
        top: rect.top + (split === "after" ? rect.height / 2 : 0),
      }
      : {
        ...rect,
        width: rect.width / 2,
        left: rect.left + (split === "after" ? rect.width / 2 : 0),
      };
    return { target: { kind: "split", groupId, position: split }, outline: half };
  }
  const dock = element.closest<HTMLElement>("[data-drop-dock]");
  if (dock !== null) {
    return {
      target: { kind: "dock", side: dock.dataset.dropDock as DockSide },
      outline: dock.getBoundingClientRect(),
    };
  }
  return null;
}

/**
 * Follows a pressed tab: becomes a drag after the threshold, tracks the target, drops on release
 * and cancels on Esc. A press that never passes the threshold stays a plain click.
 */
export function followTabPress(
  event: PointerEvent,
  panel: string,
  workspace: WorkspaceController,
  drag: Signal<TabDrag | null>,
): void {
  const document = (event.currentTarget as Element | null)?.ownerDocument;
  if (document === undefined || document === null || event.button !== 0) return;
  const startX = event.clientX;
  const startY = event.clientY;
  let dragging = false;
  const finish = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("keydown", key, true);
    drag.value = null;
  };
  const move = (moved: PointerEvent) => {
    if (!dragging && !passedDragThreshold(moved.clientX - startX, moved.clientY - startY)) return;
    dragging = true;
    const hit = dropTargetAt(document, moved.clientX, moved.clientY);
    drag.value = { panel, target: hit?.target ?? null, outline: hit?.outline ?? null };
  };
  const up = () => {
    const target = drag.peek()?.target ?? null;
    finish();
    if (dragging && target !== null) workspace.dispatch({ type: "drop", panel, target });
  };
  const key = (pressed: KeyboardEvent) => {
    if (pressed.key !== "Escape") return;
    pressed.preventDefault();
    pressed.stopPropagation();
    finish();
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("keydown", key, true);
}
