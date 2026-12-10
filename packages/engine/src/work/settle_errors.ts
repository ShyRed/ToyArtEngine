/**
 * The settle errors (QA-24, M24 contract §3.5, §3.6, §10): TAE9051 when the engine does not settle
 * and TAE9052 when work lands during a measurement. Raised by `TestWorld.settle()` and the e2e
 * helpers `settlePage()` / `measureSettled()`, never by a running Game, so the catalog lives apart
 * from `engine_errors.ts` and `tools/catalog.ts` adds it to the engine catalog. Docs:
 * docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** `name: count` pairs of a pending map, largest first. */
function listPending(pending: Readonly<Record<string, number>>): string {
  const entries = Object.entries(pending).sort((a, b) => b[1] - a[1]);
  return entries.length === 0 ? "none" : entries.map(([name, n]) => `${name} ${n}`).join(", ");
}

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const settleErrorTemplates = {
  notSettled: /* @__PURE__ */ errorTemplate<
    { site: string; waitedMs: number; pending: Readonly<Record<string, number>> }
  >()({
    code: "TAE9051",
    title: "Engine did not settle",
    level: "error",
    what: (p) =>
      `${p.site} gave up after ${Math.round(p.waitedMs)} ms; Work Queues still pending: ${
        listPending(p.pending)
      }.`,
    why: () =>
      "Settle waits until no Work Queue has pending work for two quiet Frames; a queue that never empties keeps the engine busy (ADR 0131).",
    fix: () =>
      "Look at the pending queues: fix work that never finishes, or raise timeoutMs only for a known slow cold path.",
  }),
  workDuringMeasurement: /* @__PURE__ */ errorTemplate<
    { label: string; queues: readonly string[] }
  >()({
    code: "TAE9052",
    title: "Work landed during a measurement",
    level: "error",
    what: (p) =>
      `The measurement "${p.label}" saw work in these Work Queues: ${p.queues.join(", ")}.`,
    why: () =>
      "A queue's completed count changed or its pending count was not 0 while measuring, so the measured state was not final.",
    fix: () =>
      "Find what started the work during the measurement (a late load, bake or compile) and make it finish before settle resolves.",
  }),
} as const;

/** Typed factories for the settle errors. */
export const settleErrors = defineErrors(settleErrorTemplates);
