/**
 * `ui.toasts` as a small eager facade (M22 contract §2.3): the toast code (`toasts.ts`, with its
 * rules, icons and timers) loads through `import()` with the first `show`, counted by the Work
 * Queue `ui-modules`, so a Game that never shows a toast does not download it.
 *
 * - `show` checks its options at the call site (TAE9405) and returns a handle at once; toasts
 *   shown while the code loads wait in order and are handed over when it is in, so they appear in
 *   the first flush after the load, each with its full time.
 * - `count`, `clear` and the handles' `dismiss` and `closed` work before the load too.
 * - The part takes part in the flush once the code has loaded.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { uiErrors } from "../ui_errors.ts";
import type { UiPartDeps } from "../ui_runtime_types.ts";
import {
  type ToastHandle,
  type ToastOptions,
  toastProblems,
  type UiToasts,
  type UiToastsPart,
} from "./toast_types.ts";

/** Loads the toast code (tests pass their own). */
export type ToastsLoader = () => Promise<(deps: UiPartDeps) => UiToastsPart>;

/** The default loader: `toasts.ts` through `import()`. */
const DEFAULT_LOADER: ToastsLoader = () =>
  import("./toasts.ts").then((module) => module.createToasts);

/** A toast shown before the code loaded. */
interface WaitingToast {
  readonly options: ToastOptions;
  readonly resolve: () => void;
  /** The real handle once handed over. */
  real: ToastHandle | null;
}

/** Creates the toasts part of one runtime; the toast code loads with the first toast. */
export function createLazyToasts(
  deps: UiPartDeps,
  load: ToastsLoader = DEFAULT_LOADER,
): UiToastsPart {
  let part: UiToastsPart | null = null;
  let waiting: WaitingToast[] = [];
  let loading = false;
  let disposed = false;

  const handOver = (loaded: UiToastsPart) => {
    part = loaded;
    const handed = waiting;
    waiting = [];
    for (const toast of handed) {
      toast.real = loaded.toasts.show(toast.options);
      toast.real.closed.then(toast.resolve);
    }
  };
  const start = () => {
    if (loading || disposed) return;
    loading = true;
    deps.modules.track(
      load().then((create) => {
        if (!disposed) handOver(create(deps));
      }).catch((error) => {
        loading = false;
        for (const toast of waiting) toast.resolve();
        waiting = [];
        getLogger("ui").warn(`ui.toasts could not load: ${(error as Error)?.message ?? error}`);
      }),
    );
  };

  const toasts: UiToasts = {
    show(options) {
      const problems = toastProblems(options);
      if (problems.length > 0) {
        throw uiErrors.invalidUiArguments({ site: "ui.toasts.show" }, problems);
      }
      if (part !== null) return part.toasts.show(options);
      let resolve!: () => void;
      const closed = new Promise<void>((done) => (resolve = done));
      const toast: WaitingToast = { options, resolve, real: null };
      waiting.push(toast);
      start();
      return {
        dismiss() {
          if (toast.real !== null) {
            toast.real.dismiss();
            return;
          }
          const index = waiting.indexOf(toast);
          if (index < 0) return;
          waiting.splice(index, 1);
          resolve();
        },
        closed,
      };
    },
    get count() {
      return part !== null ? part.toasts.count : waiting.length;
    },
    clear() {
      for (const toast of waiting) toast.resolve();
      waiting = [];
      part?.toasts.clear();
    },
  };

  return {
    toasts,
    evaluate: (frame) => part?.evaluate?.(frame),
    read: () => part?.read?.(),
    write: () => part?.write?.(),
    dispose() {
      disposed = true;
      toasts.clear();
      part?.dispose?.();
    },
  };
}
