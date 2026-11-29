/**
 * `ui.announce` (M05 contract §12.2): the Overlay's two persistent live regions (polite and
 * assertive) that speech bubbles, toasts, the loading screen and opt-in HUD counters share.
 *
 * Texts are queued and written in the flush's write pass, at most once per region (the texts of one
 * flush joined with ". "). An identical text announced again within {@link ANNOUNCE_COALESCE_S} of
 * real time is dropped, so a toast and a counter saying the same thing do not repeat it. Without
 * regions (headless without a document, or detached) announcing is a no-op.
 *
 * @module
 */

import type { UiElement } from "../dom/ui_dom.ts";

/** Seconds of real time within which an identical text is coalesced (TUNED). */
export const ANNOUNCE_COALESCE_S = 1;

/** The announcer of one Overlay. */
export interface UiAnnouncer {
  /** Queues `text` for the next write pass (polite unless `assertive`). */
  announce(text: string, options?: { readonly assertive?: boolean }): void;
  /** Sets the region elements (null while detached: texts are dropped). */
  attach(polite: UiElement | null, assertive: UiElement | null): void;
  /**
   * Evaluate pass: advances the coalescing clock by the Frame's real time. Takes the frame, not
   * the number: a fraction passed as an argument is boxed (allocated) in code V8 has not fully
   * optimized yet, which the PERF-05 flush gate would catch.
   */
  advance(frame: { readonly realDelta: number }): void;
  /** Write pass: at most one write per region. */
  write(): void;
}

/** A new announcer without regions. */
export function createAnnouncer(): UiAnnouncer {
  let polite: UiElement | null = null;
  let assertive: UiElement | null = null;
  const politeTexts: string[] = [];
  const assertiveTexts: string[] = [];
  /** Real time of the last announcement of each text (pruned when older than the window). */
  const lastSpoken = new Map<string, number>();
  // Real seconds since creation. A Float64Array, not a `let`: a captured `let` holding a fraction
  // is boxed, so `clock += realDelta` would allocate a heap number every flush (PERF-05).
  const clock = new Float64Array(1);

  const flushRegion = (region: UiElement | null, texts: string[]) => {
    if (texts.length === 0) return;
    if (region !== null) region.textContent = texts.join(". ");
    texts.length = 0;
  };

  return {
    announce(text, options) {
      if (polite === null || text === "") return;
      const spoken = lastSpoken.get(text);
      if (spoken !== undefined && clock[0] - spoken < ANNOUNCE_COALESCE_S) return;
      lastSpoken.set(text, clock[0]);
      (options?.assertive === true ? assertiveTexts : politeTexts).push(text);
    },
    attach(politeRegion, assertiveRegion) {
      polite = politeRegion;
      assertive = assertiveRegion;
      if (polite === null) {
        politeTexts.length = 0;
        assertiveTexts.length = 0;
      }
    },
    advance(frame) {
      clock[0] += frame.realDelta;
      if (lastSpoken.size === 0) return;
      for (const [text, time] of lastSpoken) {
        if (clock[0] - time >= ANNOUNCE_COALESCE_S) lastSpoken.delete(text);
      }
    },
    write() {
      flushRegion(polite, politeTexts);
      flushRegion(assertive, assertiveTexts);
    },
  };
}
