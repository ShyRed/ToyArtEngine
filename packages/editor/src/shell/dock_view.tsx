/** @jsxImportSource preact */
/**
 * A dock of the docking workspace (M22 §7): a header with the collapse toggle, its tab groups
 * split along the long axis with focusable splitters, and a resize edge toward the viewport. Edges
 * and splitters move with the pointer and with arrow keys (8 px, 32 px with Shift). A dock without
 * groups is drawn only during a tab drag, as a drop target.
 *
 * @module
 */

import type { Signal } from "@preact/signals";
import type { VNode } from "preact";
import type { SessionInternals } from "../session/editor_state.ts";
import { IconButton } from "../ui/icon_button.tsx";
import { arrowResizeDelta, stacksVertically } from "../workspace/drop_target.ts";
import type { DockSide } from "../workspace/workspace_layout.ts";
import type { WorkspaceAction } from "../workspace/workspace_model.ts";
import type { TabDrag } from "./tab_drag.ts";
import { TabGroupView } from "./tab_group_view.tsx";

/** Calls `onDelta(px)` while the pointer drags from `event` (px along `axis`, signed). */
function trackPointer(
  event: PointerEvent,
  axis: "horizontal" | "vertical",
  onDelta: (px: number) => void,
): void {
  const target = event.currentTarget as HTMLElement;
  const start = axis === "horizontal" ? event.clientX : event.clientY;
  let last = start;
  target.setPointerCapture?.(event.pointerId);
  const move = (moved: PointerEvent) => {
    const now = axis === "horizontal" ? moved.clientX : moved.clientY;
    onDelta(now - last);
    last = now;
  };
  const up = () => {
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
}

/** Props of {@link DockView}. */
export interface DockViewProps {
  readonly internals: SessionInternals;
  readonly side: DockSide;
  readonly drag: Signal<TabDrag | null>;
}

/** One dock. */
export function DockView({ internals, side, drag }: DockViewProps): VNode | null {
  const { workspace } = internals;
  const dock = workspace.layout.value.docks[side];
  if (dock.groups.length === 0 && drag.value === null) return null;
  const dispatch = (action: WorkspaceAction) => workspace.dispatch(action);
  const vertical = stacksVertically(side);
  const across = side === "bottom" ? "vertical" : "horizontal";
  // Moving toward the viewport grows the dock: right for left, left for right, up for bottom.
  const grow = side === "left" ? 1 : -1;
  const resize = (px: number) =>
    dispatch({
      type: "resizeDock",
      side,
      size: workspace.layout.peek().docks[side].size + px * grow,
    });
  const longAxis = (element: HTMLElement | null) => {
    const rect = element?.closest(".tae-dock-groups")?.getBoundingClientRect();
    return (vertical ? rect?.height : rect?.width) ?? 0;
  };
  const sizeStyle = side === "bottom" ? `height:${dock.size}px` : `width:${dock.size}px`;
  return (
    <aside
      class={`tae-dock tae-dock-${side}`}
      style={dock.collapsed ? "" : sizeStyle}
      data-collapsed={String(dock.collapsed)}
      data-drop-dock={side}
      aria-label={`${side} dock`}
    >
      <div class="tae-dock-header">
        <IconButton
          icon={dock.collapsed ? "chevron-up" : "chevron-down"}
          label={dock.collapsed ? `Expand ${side} dock` : `Collapse ${side} dock`}
          onClick={() => dispatch({ type: "setCollapsed", side, collapsed: !dock.collapsed })}
        />
      </div>
      <div class={`tae-dock-groups${vertical ? "" : " tae-dock-groups-row"}`}>
        {dock.groups.map((group, index) => [
          index === 0 ? null : (
            <div
              key={`split-${group.id}`}
              class="tae-splitter"
              role="separator"
              tabIndex={0}
              aria-orientation={vertical ? "horizontal" : "vertical"}
              aria-label={`Resize ${side} dock groups`}
              onPointerDown={(event) => {
                const length = longAxis(event.currentTarget as HTMLElement);
                trackPointer(event, vertical ? "vertical" : "horizontal", (px) =>
                  dispatch({
                    type: "resizeGroups",
                    side,
                    index: index - 1,
                    deltaPx: px,
                    lengthPx: length,
                  }));
              }}
              onKeyDown={(event) => {
                const px = arrowResizeDelta(
                  event.key,
                  event.shiftKey,
                  vertical ? "vertical" : "horizontal",
                );
                if (px === 0) return;
                event.preventDefault();
                dispatch({
                  type: "resizeGroups",
                  side,
                  index: index - 1,
                  deltaPx: px,
                  lengthPx: longAxis(event.currentTarget as HTMLElement),
                });
              }}
            />
          ),
          <TabGroupView
            key={group.id}
            internals={internals}
            side={side}
            group={group}
            drag={drag}
          />,
        ])}
      </div>
      {dock.collapsed ? null : (
        <div
          class="tae-resize"
          role="separator"
          tabIndex={0}
          aria-orientation={side === "bottom" ? "horizontal" : "vertical"}
          aria-label={`Resize ${side} dock`}
          aria-valuenow={dock.size}
          onPointerDown={(event) => trackPointer(event, across, resize)}
          onKeyDown={(event) => {
            const px = arrowResizeDelta(event.key, event.shiftKey, across);
            if (px === 0) return;
            event.preventDefault();
            resize(px);
          }}
        />
      )}
    </aside>
  );
}
