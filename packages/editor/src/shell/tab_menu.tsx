/** @jsxImportSource preact */
/**
 * The keyboard path of the docking workspace (M22 §7.2): a tab's context menu (Shift+F10 or the
 * tab's ⋯ button) with "Move to left dock / right dock / bottom dock" and "Close panel". Each
 * item gives the same result as the matching drop. Esc closes the menu; focus returns to the tab.
 *
 * @module
 */

import type { VNode } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { WorkspaceController } from "../workspace/workspace_controller.ts";
import { DOCK_SIDES, type DockSide } from "../workspace/workspace_layout.ts";

/** Props of {@link TabMenu}. */
export interface TabMenuProps {
  readonly panel: string;
  readonly title: string;
  /** The dock the panel is in now (its own entry is left out). */
  readonly side: DockSide;
  readonly workspace: WorkspaceController;
  readonly onClose: () => void;
}

const DOCK_NAMES: Readonly<Record<DockSide, string>> = {
  left: "left dock",
  right: "right dock",
  bottom: "bottom dock",
};

/** The tab's context menu. */
export function TabMenu(props: TabMenuProps): VNode {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, []);
  const choose = (run: () => void) => {
    run();
    props.onClose();
  };
  return (
    <div
      ref={menu}
      class="tae-menu tae-tab-menu"
      role="menu"
      aria-label={`${props.title} panel`}
      onKeyDown={(event) => {
        const list = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
        const at = list.indexOf(event.target as HTMLElement);
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          props.onClose();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          list[(at + step + list.length) % list.length]?.focus();
        }
      }}
    >
      {DOCK_SIDES.filter((side) => side !== props.side).map((side) => (
        <button
          key={side}
          type="button"
          role="menuitem"
          onClick={() =>
            choose(() =>
              props.workspace.dispatch({
                type: "drop",
                panel: props.panel,
                target: { kind: "dock", side },
              })
            )}
        >
          Move to {DOCK_NAMES[side]}
        </button>
      ))}
      <button
        type="button"
        role="menuitem"
        onClick={() =>
          choose(() => props.workspace.dispatch({ type: "close", panel: props.panel }))}
      >
        Close panel
      </button>
    </div>
  );
}
