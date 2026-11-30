/** @jsxImportSource preact */
/**
 * A dock (M08 §19): tabs for its visible panels, a collapse button and a resize handle. Panel
 * roots carry `data-editor-panel`.
 *
 * @module
 */

import type { VNode } from "preact";
import type { EditorContext, EditorPanel } from "../extensions/define_extension.ts";
import { clampDockSize, type DockLayout } from "./layout_store.ts";

/** Props of {@link Dock}. */
export interface DockProps {
  readonly side: "left" | "right" | "bottom";
  readonly panels: readonly EditorPanel[];
  readonly layout: DockLayout;
  readonly onLayout: (layout: DockLayout) => void;
  readonly onHide: (panel: string) => void;
  /** The active tab's panel name (null: the first panel). */
  readonly active: string | null;
  readonly onActivate: (panel: string) => void;
  readonly context: EditorContext;
}

/** One dock with its panels as tabs. */
export function Dock(props: DockProps): VNode | null {
  if (props.panels.length === 0) return null;
  const current = props.panels.find((panel) => panel.name === props.active) ?? props.panels[0];
  const { side, layout } = props;
  const sizeStyle = side === "bottom" ? `height:${layout.size}px` : `width:${layout.size}px`;
  const startResize = (event: PointerEvent) => {
    const startX = event.clientX;
    const startY = event.clientY;
    const startSize = layout.size;
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture?.(event.pointerId);
    const move = (moved: PointerEvent) => {
      const delta = side === "left"
        ? moved.clientX - startX
        : side === "right"
        ? startX - moved.clientX
        : startY - moved.clientY;
      props.onLayout({ ...layout, size: clampDockSize(startSize + delta) });
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };
  return (
    <aside
      class={`tae-dock tae-dock-${side}`}
      style={layout.collapsed ? "" : sizeStyle}
      data-collapsed={String(layout.collapsed)}
      aria-label={`${side} dock`}
    >
      <div class="tae-dock-header" role="tablist">
        <button
          type="button"
          aria-label={layout.collapsed ? `Expand ${side} dock` : `Collapse ${side} dock`}
          onClick={() => props.onLayout({ ...layout, collapsed: !layout.collapsed })}
        >
          {layout.collapsed ? "+" : "−"}
        </button>
        {props.panels.map((panel) => (
          <button
            key={panel.name}
            type="button"
            role="tab"
            aria-selected={panel === current}
            onClick={() => {
              props.onActivate(panel.name);
              if (layout.collapsed) props.onLayout({ ...layout, collapsed: false });
            }}
          >
            {panel.title}
          </button>
        ))}
        <button
          type="button"
          aria-label={`Hide ${current.title}`}
          onClick={() => props.onHide(current.name)}
        >
          ×
        </button>
      </div>
      <div class="tae-dock-body" role="tabpanel" data-editor-panel={current.name}>
        {current.render(props.context)}
      </div>
      {layout.collapsed ? null : (
        <button
          type="button"
          class="tae-resize"
          aria-label={`Resize ${side} dock`}
          onPointerDown={startResize}
        />
      )}
    </aside>
  );
}
