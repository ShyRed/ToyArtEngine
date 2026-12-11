/**
 * `ui.speech` bubbles as a small eager facade (M22 contract §2.3): the bubble code (`speech.ts`,
 * the typewriter and its anchors) loads through `import()` with the first `ui.speech` call,
 * counted by the Work Queue `ui-modules`, so a Game that never shows a bubble does not download it.
 *
 * - `show` checks its options at the call site (TAE9405) and returns a handle at once; bubbles
 *   shown while the code loads open, in order, when it is in.
 * - Before that a handle is not `revealed`; `skip` and `dismiss` are kept and applied on open
 *   (a dismissed bubble never opens), and `closed` resolves when the bubble is gone.
 * - A failed load warns once per attempt, closes the waiting bubbles, and the next `show` retries.
 *
 * @module
 */

import type { Entity } from "@toyart/core";
import { getLogger } from "@toyart/core";
import { uiErrors } from "../ui_errors.ts";
import type { UiPartDeps } from "../ui_runtime_types.ts";
import type { SpeechHandle, SpeechOptions, UiSpeechBubbles } from "./speech.ts";
import { speechProblems } from "./speech_problems.ts";

/** Loads the bubble code (tests pass their own). */
export type SpeechBubblesLoader = () => Promise<(deps: UiPartDeps) => UiSpeechBubbles>;

/** The default loader: `speech.ts` through `import()`. */
const DEFAULT_LOADER: SpeechBubblesLoader = () =>
  import("./speech.ts").then((module) => module.createSpeechBubbles);

/** A bubble shown before the code loaded. */
interface WaitingBubble {
  readonly entity: Entity;
  readonly options: SpeechOptions;
  readonly resolve: () => void;
  skipped: boolean;
  /** The real handle once opened. */
  real: SpeechHandle | null;
}

/** Creates the speech bubbles of one runtime; the bubble code loads with the first bubble. */
export function createLazySpeechBubbles(
  deps: UiPartDeps,
  load: SpeechBubblesLoader = DEFAULT_LOADER,
): UiSpeechBubbles {
  let bubbles: UiSpeechBubbles | null = null;
  let waiting: WaitingBubble[] = [];
  let loading = false;
  let disposed = false;

  const open = (loaded: UiSpeechBubbles) => {
    bubbles = loaded;
    const opening = waiting;
    waiting = [];
    for (const bubble of opening) {
      bubble.real = loaded.show(bubble.entity, bubble.options);
      if (bubble.skipped) bubble.real.skip();
      bubble.real.closed.then(bubble.resolve);
    }
  };
  const start = () => {
    if (loading || disposed) return;
    loading = true;
    deps.modules.track(
      load().then((create) => {
        if (!disposed) open(create(deps));
      }).catch((error) => {
        loading = false;
        for (const bubble of waiting) bubble.resolve();
        waiting = [];
        getLogger("ui").warn(`ui.speech could not load: ${(error as Error)?.message ?? error}`);
      }),
    );
  };

  return {
    show(entity, options) {
      const problems = speechProblems(options);
      if (problems.length > 0) throw uiErrors.invalidUiArguments({ site: "ui.speech" }, problems);
      if (bubbles !== null) return bubbles.show(entity, options);
      let resolve!: () => void;
      const closed = new Promise<void>((done) => (resolve = done));
      const bubble: WaitingBubble = { entity, options, resolve, skipped: false, real: null };
      waiting.push(bubble);
      start();
      return {
        get revealed() {
          return bubble.real?.revealed ?? false;
        },
        skip() {
          if (bubble.real !== null) bubble.real.skip();
          else bubble.skipped = true;
        },
        dismiss() {
          if (bubble.real !== null) {
            bubble.real.dismiss();
            return;
          }
          const index = waiting.indexOf(bubble);
          if (index < 0) return;
          waiting.splice(index, 1);
          resolve();
        },
        closed,
      };
    },
    evaluate: (frame) => bubbles?.evaluate(frame),
    write: () => bubbles?.write(),
    dispose() {
      disposed = true;
      for (const bubble of waiting) bubble.resolve();
      waiting = [];
      bubbles?.dispose();
    },
  };
}
