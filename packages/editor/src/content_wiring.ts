/**
 * Connects the content tools (stream B2) to a mounted shell (M08 §12-§17): every loaded Edit State
 * is tracked as the save target (so saves carry its revision and a newer Draft is offered), the
 * Problems list feeds the toolbar counts and the test hooks, and save, upload and Level toasts go
 * to the Game's toasts. The layer tools' hide and lock stay applied while the editor is open.
 *
 * @module
 */

import { effect } from "@preact/signals";
import { connectLayerVisibility } from "./layers/layer_wiring.ts";
import { workingSettings } from "./levels/level_settings_panel.tsx";
import { problemCounts } from "./problems/problems_panel.tsx";
import { contentStateOf, trackLevel } from "./save/content_state.ts";
import type { SessionInternals } from "./session/editor_state.ts";

/** Wires the content state of `internals`' session to the shell; returns the disconnect. */
export function connectContent(internals: SessionInternals): () => void {
  const { context, loader, ui, host } = internals;
  const state = contentStateOf(context);
  const track = (id: string) => trackLevel(context, { id, revision: loader.baseRevision.peek() });
  const current = context.session.base.peek();
  if (current !== null) track(current.id);
  const stopLoaded = loader.onLoaded((document) => {
    if (document !== null) track(document.id);
    else state.save.track(null);
  });
  const stopCounts = effect(() => {
    ui.problemCounts.value = problemCounts(state.problems.value);
  });
  let shown = state.save.toasts.peek().length;
  const stopToasts = effect(() => {
    const toasts = state.save.toasts.value;
    for (; shown < toasts.length; shown++) host.ui.toasts.show({ text: toasts[shown] });
  });
  const stopLayers = connectLayerVisibility({
    renderer: host.renderer,
    world: host.world,
    tools: state.layers,
    mode: internals.session.mode,
    changes: internals.changes,
    sideScroller: () => workingSettings(context).perspective === "sideScroller",
  });
  return () => {
    stopLoaded();
    stopCounts();
    stopToasts();
    stopLayers();
  };
}
