/**
 * Game-defined Workspace Layouts (M22 §7.1): `EditorExtension.workspaceLayouts` are validated and
 * added after the built-ins. An invalid layout, or one whose name a built-in or an earlier layout
 * already uses, is skipped with TAE9616 naming the Extension; the editor still opens.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import { editorErrors } from "../editor_errors.ts";
import type { EditorExtension } from "../extensions/define_extension.ts";
import { BUILT_IN_WORKSPACE_LAYOUTS } from "./built_in_layouts.ts";
import type { WorkspaceLayout } from "./workspace_layout.ts";
import { workspaceLayoutProblem } from "./workspace_validate.ts";

/** The valid Extension layouts, in Extension order; problems are logged as TAE9616. */
export function extensionWorkspaceLayouts(
  extensions: readonly EditorExtension[],
  log?: Pick<Logger, "error">,
): WorkspaceLayout[] {
  const names = new Set(BUILT_IN_WORKSPACE_LAYOUTS.map((layout) => layout.name));
  const layouts: WorkspaceLayout[] = [];
  for (const extension of extensions) {
    for (const layout of extension.workspaceLayouts ?? []) {
      const label = typeof layout?.name === "string" ? layout.name : "(unnamed)";
      const skip = (problem: string) =>
        log?.error(editorErrors.invalidWorkspaceLayout({
          extension: extension.name,
          layout: label,
          problem,
        }));
      const problem = workspaceLayoutProblem(layout);
      if (problem !== null) {
        skip(`${problem.path}: ${problem.problem}`);
        continue;
      }
      if (names.has(layout.name)) {
        skip(`the name "${layout.name}" is already used`);
        continue;
      }
      names.add(layout.name);
      layouts.push(layout);
    }
  }
  return layouts;
}
