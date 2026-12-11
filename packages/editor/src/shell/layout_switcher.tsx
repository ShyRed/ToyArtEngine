/** @jsxImportSource preact */
/**
 * The layout switcher (M22 §7.2): picks the active Workspace Layout (built-ins, then Extension
 * layouts); each keeps its own arrangement. The reset button runs "Reset Workspace Layout".
 *
 * @module
 */

import type { VNode } from "preact";
import type { SessionInternals } from "../session/editor_state.ts";
import { ActionButton } from "./action_button.tsx";
import { WORKSPACE_RESET_COMMAND } from "../palette/workspace_commands.ts";

/** The switcher in the top toolbar. */
export function LayoutSwitcher({ internals }: { readonly internals: SessionInternals }): VNode {
  const { workspace } = internals;
  return (
    <div class="tae-toolbar-group tae-layout-switcher">
      <select
        aria-label="Workspace Layout"
        data-editor-action="editorWorkspace"
        value={workspace.layout.value.name}
        onChange={(event) =>
          workspace.activateLayout((event.currentTarget as HTMLSelectElement).value)}
      >
        {workspace.definitions.map((layout) => (
          <option key={layout.name} value={layout.name}>{layout.title}</option>
        ))}
      </select>
      <ActionButton internals={internals} id={WORKSPACE_RESET_COMMAND} icon="rotate-ccw" />
    </div>
  );
}
