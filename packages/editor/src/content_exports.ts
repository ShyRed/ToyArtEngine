/**
 * The public exports of the content tools (stream B2), re-exported by `mod.ts` (M08 §22.1):
 * problems (§17), the side-scroller layer depths (§15.3), Drafts (§12.4) and the content tools'
 * installation point.
 *
 * @module
 */

export type { EditorProblem } from "./problems/problems.ts";
export { collectProblems, PROBLEMS_DEBOUNCE_MS } from "./problems/problems.ts";
export { LAYER_DEPTHS } from "./layers/layer_depths.ts";
export { DRAFT_INTERVAL_MS } from "./save/drafts.ts";
export type { ContentTools } from "./save/content_tools.ts";
export { installContentTools } from "./save/content_tools.ts";
export { trackLevel } from "./save/content_state.ts";
export { ContentDialogs } from "./save/save_dialogs.tsx";
export { problemCounts } from "./problems/problems_panel.tsx";
