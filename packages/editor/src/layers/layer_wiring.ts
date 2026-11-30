/**
 * Keeps the side-scroller layer tools' hide and lock applied for the whole editor session (M08
 * §15.3), not only while the Layers panel is shown: the hidden and locked Entities are recomputed
 * after every toggle, command, undo, redo and load (spawned and moved Entities included), and
 * cleared in a Test Run, in a Level that is not a side-scroller, and when the editor closes.
 *
 * @module
 */

import { effect, type ReadonlySignal } from "@preact/signals";
import type { World } from "@toyart/core";
import type { ContentRendererLike } from "../save/seams.ts";
import { applyLayerVisibility, type LayerTools } from "./layer_tools.ts";

/** What {@link connectLayerVisibility} reads. */
export interface LayerVisibilitySources {
  readonly renderer: ContentRendererLike;
  readonly world: World;
  readonly tools: Pick<LayerTools, "locked" | "hidden">;
  /** The editor mode: the layer tools apply in Edit Mode only. */
  readonly mode: ReadonlySignal<"edit" | "testRun">;
  /** Increments after every command, undo, redo, load and Test Run stop. */
  readonly changes: ReadonlySignal<number>;
  /** Whether the edited Level is a side-scroller (read inside the effect: signals are tracked). */
  sideScroller(): boolean;
}

/** Applies the layer tools to the renderer until the returned function is called. */
export function connectLayerVisibility(sources: LayerVisibilitySources): () => void {
  const { renderer, world, tools } = sources;
  const stop = effect(() => {
    void sources.changes.value;
    const active = sources.mode.value === "edit" && sources.sideScroller();
    applyLayerVisibility(renderer, world, tools, active);
  });
  return () => {
    stop();
    applyLayerVisibility(renderer, world, tools, false);
  };
}
