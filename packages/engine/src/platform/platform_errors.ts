/**
 * The platform error catalog (CORE-17, PERF-02; M18 contract §4.1, §6, §18): TAE9045, TAE9046
 * (logged at info level with its code; catalog levels are "error" and "warn") and TAE9050. It
 * lives apart from `engine_errors.ts` so its text loads only with the code that raises it (M18
 * §2.3); `tools/catalog.ts` adds it to the engine catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const platformErrorTemplates = {
  fullscreenUnavailable: /* @__PURE__ */ errorTemplate<{ reason: string }>()({
    code: "TAE9045",
    title: "Fullscreen not available",
    level: "warn",
    what: (p) => `game.platform.fullscreen.request() did not enter fullscreen: ${p.reason}.`,
    why: () =>
      "Fullscreen needs a browser that supports it (document.fullscreenEnabled) and a call inside a user gesture (a click or key press handler).",
    fix: () =>
      "Call it from a button or key handler, and hide the option when game.platform.capabilities.fullscreen is false.",
  }),
  orientationLockRefused: /* @__PURE__ */ errorTemplate<{ orientation: string; reason: string }>()(
    {
      code: "TAE9046",
      title: "Orientation lock refused",
      level: "warn",
      what: (p) => `Locking the screen to ${p.orientation} was refused: ${p.reason}.`,
      why: () =>
        "Most mobile browsers lock the orientation only in fullscreen, and desktop browsers usually not at all.",
      fix: () =>
        "None needed; the Game keeps working in the current orientation. Set createGame({ platform: { orientation } }) to retry on fullscreen entry.",
    },
  ),
  memoryBudgetExceeded: /* @__PURE__ */ errorTemplate<
    { kind: "heap" | "texture"; usedMb: number; budgetMb: number; deviceClass: string }
  >()({
    code: "TAE9050",
    title: "Memory budget exceeded",
    level: "warn",
    what: (p) =>
      `The ${p.kind} memory is ${
        p.usedMb.toFixed(0)
      } MB, over the ${p.deviceClass} budget of ${p.budgetMb} MB.`,
    why: () =>
      "PERF-02 budgets: JS heap 512 MB (desktop) / 256 MB (mobile), texture memory 1024 MB / 256 MB; above them devices of that class run out of memory or reload the page.",
    fix: () =>
      "Unload Assets you no longer need, use smaller or KTX2 textures, stream fewer Chunks, and look for growing collections (__toyart.perf() reports heapMb and textureMb).",
  }),
} as const;

/** Typed factories for the platform errors. */
export const platformErrors = defineErrors(platformErrorTemplates);
