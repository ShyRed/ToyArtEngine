/**
 * The ui runtime's on-demand modules (M22 contract §2.3): code a Game needs only once it uses a
 * feature (the German engine String Table, the Pseudo-locale, area style sheets, the loading view,
 * toasts) loads through `import()` and is counted by the Work Queue `ui-modules`. The ui Plugin
 * registers the queue (M24 §3), so `game.work.settle()` waits for these loads, and a browser Game
 * waits for it before its first Frame, so the first Frame already has the texts and the styles of
 * every widget built before it.
 *
 * @module
 */

import { type CountedQueue, createCountedQueue, type WorkQueue } from "@toyart/core";

/** Name of the ui runtime's Work Queue of on-demand modules. */
export const UI_MODULES_QUEUE = "ui-modules";

/** Counts the on-demand module loads of one ui runtime. */
export interface UiModuleLoads {
  /** Counts `loading` in {@link queue} until it settles; returns it unchanged. */
  track<T>(loading: Promise<T>): Promise<T>;
  /** The Work Queue `ui-modules`. */
  readonly queue: WorkQueue;
}

/** The counter of each runtime, for widget code that only holds the `UiRuntime`. */
const loadsByRuntime = new WeakMap<object, UiModuleLoads>();

/** Records `loads` as the counter of `ui` (the runtime does it in its constructor). */
export function registerModuleLoads(ui: object, loads: UiModuleLoads): void {
  loadsByRuntime.set(ui, loads);
}

/** The counter of `ui`, or null for a runtime that has none (test doubles). */
export function moduleLoadsOf(ui: object): UiModuleLoads | null {
  return loadsByRuntime.get(ui) ?? null;
}

/** Creates the module loads counter of one runtime. */
export function createUiModuleLoads(): UiModuleLoads {
  const queue: CountedQueue = createCountedQueue(UI_MODULES_QUEUE);
  return {
    queue,
    track(loading) {
      queue.started();
      loading.then(() => queue.finished(), () => queue.finished());
      return loading;
    },
  };
}
