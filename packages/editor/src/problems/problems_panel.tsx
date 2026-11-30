/** @jsxImportSource preact */
/**
 * The Problems panel (EDT-22, M08 §17): the Edit State's problems, errors first. Clicking a problem
 * selects its Entity and asks the session to focus it and the inspector field.
 *
 * @module
 */

import type { VNode } from "preact";
import { contentStateOf } from "../save/content_state.ts";
import type { ContentContext, ContentPanel } from "../save/seams.ts";
import type { EditorProblem } from "./problems.ts";

/** Error and warning counts for the toolbar. */
export function problemCounts(
  problems: readonly EditorProblem[],
): { readonly errors: number; readonly warnings: number } {
  const errors = problems.filter((problem) => problem.severity === "error").length;
  return { errors, warnings: problems.length - errors };
}

/** The session's optional focus seam: frame the Entity and scroll the inspector to a field. */
type FocusSeam = { focus?(uid: string, component?: string, path?: string): void };

/** Selects and focuses the problem's Entity. */
export function jumpToProblem(context: ContentContext, problem: EditorProblem): void {
  if (problem.uid === undefined) return;
  context.session.selection.set([problem.uid]);
  (context.session as FocusSeam).focus?.(problem.uid, problem.component, problem.path);
}

function ProblemsView(props: { readonly context: ContentContext }): VNode {
  const state = contentStateOf(props.context);
  const problems = state.problems.value;
  const counts = problemCounts(problems);
  return (
    <section aria-label="Problems">
      <p role="status">
        {counts.errors} errors, {counts.warnings} warnings
        <button
          type="button"
          data-editor-action="editor.refreshProblems"
          onClick={() => state.refreshProblems()}
        >
          Refresh
        </button>
      </p>
      <ul class="toyart-editor-list">
        {problems.map((problem, index) => (
          <li key={index} data-severity={problem.severity}>
            <button
              type="button"
              disabled={problem.uid === undefined}
              onClick={() => jumpToProblem(props.context, problem)}
            >
              <span class="toyart-editor-code">{problem.code}</span> {problem.message}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Problems panel (bottom dock). */
export const PROBLEMS_PANEL: ContentPanel = {
  name: "problems",
  title: "Problems",
  dock: "bottom",
  render: (context) => <ProblemsView context={context} />,
};
