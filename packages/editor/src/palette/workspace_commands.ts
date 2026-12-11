/**
 * Workspace commands (M22 §6.2, §7.2): `editorWorkspace.<name>` activates a Workspace Layout
 * (Ctrl+1/2/3 for the built-ins, through Editor Actions), `editorWorkspaceReset` restores the
 * active layout's definition and `editorToggleTheme` switches the Studio Theme between dark and
 * light.
 *
 * @module
 */

import type { EditorContext, PaletteCommand } from "../extensions/define_extension.ts";
import type { EditorHost } from "../host.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { EDITOR_ACTIONS } from "../shortcuts/editor_actions.ts";
import type { WorkspaceLayout } from "../workspace/workspace_layout.ts";

/** Command id of a layout switch. */
export function workspaceCommandId(layout: string): string {
  return `editorWorkspace.${layout}`;
}

/** The id of "Reset Workspace Layout". */
export const WORKSPACE_RESET_COMMAND = "editorWorkspaceReset";
/** The id of "Toggle Studio Theme". */
export const TOGGLE_THEME_COMMAND = "editorToggleTheme";

/** True when the page prefers a dark colour scheme (true without a window: dark is the default). */
export function prefersDark(host: Pick<EditorHost, "container">): boolean {
  const view = host.container?.ownerDocument?.defaultView;
  try {
    return view?.matchMedia?.("(prefers-color-scheme: light)").matches !== true;
  } catch {
    return true;
  }
}

/** The default shortcut of a command from its Editor Action, if it has one. */
function shortcutOf(id: string): string | undefined {
  return EDITOR_ACTIONS.find((action) => action.command === id)?.defaults[0];
}

function command(
  id: string,
  title: string,
  run: (context: EditorContext) => void,
): PaletteCommand {
  const shortcut = shortcutOf(id);
  return shortcut === undefined ? { id, title, run } : { id, title, shortcut, run };
}

/** The workspace commands for `layouts` (built-ins first, then Extension layouts). */
export function workspaceCommands(layouts: readonly WorkspaceLayout[]): PaletteCommand[] {
  return [
    ...layouts.map((layout) =>
      command(
        workspaceCommandId(layout.name),
        `Workspace: ${layout.title}`,
        (context) => sessionInternals(context.session).workspace.activateLayout(layout.name),
      )
    ),
    command(
      WORKSPACE_RESET_COMMAND,
      "Reset Workspace Layout",
      (context) => sessionInternals(context.session).workspace.reset(),
    ),
    command(TOGGLE_THEME_COMMAND, "Toggle Studio Theme (dark/light)", (context) => {
      sessionInternals(context.session).workspace.toggleTheme(
        prefersDark(context.host) ? "dark" : "light",
      );
    }),
  ];
}
