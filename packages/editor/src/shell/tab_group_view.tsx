/** @jsxImportSource preact */
/**
 * One tab group of a dock (M22 §7): a tab strip (`role="tablist"`, a drop target for tabs) with
 * the panels' icon and title, a ⋯ button per active tab for the keyboard menu, and the active
 * panel's body (`data-editor-panel`), which is also the group's split drop target.
 *
 * @module
 */

import type { Signal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { EditorPanel } from "../extensions/define_extension.ts";
import type { SessionInternals } from "../session/editor_state.ts";
import { Icon } from "../ui/icon.tsx";
import { IconButton } from "../ui/icon_button.tsx";
import type { DockSide, TabGroup } from "../workspace/workspace_layout.ts";
import { panelIcon } from "./panel_icons.ts";
import { followTabPress, type TabDrag } from "./tab_drag.ts";
import { TabMenu } from "./tab_menu.tsx";

/** Props of {@link TabGroupView}. */
export interface TabGroupViewProps {
  readonly internals: SessionInternals;
  readonly side: DockSide;
  readonly group: TabGroup;
  readonly drag: Signal<TabDrag | null>;
}

/** Moves keyboard focus into a panel body the session asked to focus (`ui.focusPanel`). */
function useFocusRequest(
  internals: SessionInternals,
  name: string,
  body: { readonly current: HTMLElement | null },
): void {
  const wanted = internals.ui.focusPanel.value === name;
  useEffect(() => {
    const element = body.current;
    if (!wanted || element === null) return;
    internals.ui.focusPanel.value = null;
    const target = element.querySelector<HTMLElement>(
      "input, select, textarea, button, [tabindex]",
    ) ?? element;
    target.focus();
  }, [wanted]);
}

/** One group: tabs and the active panel. */
export function TabGroupView(props: TabGroupViewProps): VNode | null {
  const { internals, side, group } = props;
  const { workspace } = internals;
  const [menu, setMenu] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const panels = group.panels
    .map((name) => internals.extensions.panels.find((panel) => panel.name === name))
    .filter((panel): panel is EditorPanel => panel !== undefined);
  const current = panels.find((panel) => panel.name === group.active) ?? panels[0];
  useFocusRequest(internals, current?.name ?? "", body);
  if (current === undefined) return null;
  const collapsed = workspace.layout.value.docks[side].collapsed;
  return (
    <section class="tae-group" style={`flex:${group.share} 1 0`} data-group={group.id}>
      <div class="tae-tabs" role="tablist" data-drop-tabs={group.id}>
        {panels.map((panel) => {
          const icon = panelIcon(panel);
          return (
            <button
              key={panel.name}
              type="button"
              role="tab"
              class="tae-tab"
              aria-selected={panel === current}
              data-panel-tab={panel.name}
              title={panel.title}
              onPointerDown={(event) => followTabPress(event, panel.name, workspace, props.drag)}
              onClick={() => workspace.dispatch({ type: "activate", panel: panel.name })}
              onKeyDown={(event) => {
                if (event.key === "F10" && event.shiftKey) {
                  event.preventDefault();
                  setMenu(panel.name);
                }
              }}
            >
              {icon === undefined ? null : <Icon name={icon} />}
              <span>{panel.title}</span>
            </button>
          );
        })}
        <IconButton
          icon="more-horizontal"
          label={`${current.title} panel menu`}
          onClick={() => setMenu(menu === null ? current.name : null)}
        />
      </div>
      {menu === null ? null : (
        <TabMenu
          panel={menu}
          title={panels.find((panel) => panel.name === menu)?.title ?? menu}
          side={side}
          workspace={workspace}
          onClose={() => setMenu(null)}
        />
      )}
      <div
        ref={body}
        class="tae-dock-body"
        role="tabpanel"
        data-editor-panel={current.name}
        data-drop-group={group.id}
        data-drop-side={side}
        hidden={collapsed}
      >
        {current.render(internals.context)}
      </div>
    </section>
  );
}
