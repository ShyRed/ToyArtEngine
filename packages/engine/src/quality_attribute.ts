/**
 * The Quality on the Overlay root (UI-22, M22 contract §1 invariant 5, §13.3): a browser Game
 * writes `data-toy-quality="<level>"` on the Overlay root, so UI rules follow the Quality without
 * script, e.g. the pause blur (`backdrop-filter`) only at `medium` and above and never at `low`.
 *
 * The Quality is read once per ui flush (a read in `ui.schedule`) and the attribute written in the
 * write pass only when it changed (Adaptive Quality, the settings Screen, `game.renderer.quality = ...`).
 *
 * Internal module of `@toyart/engine`.
 *
 * @module
 */

import type { QualityLevel } from "@toyart/render";
import type { UiRuntime } from "@toyart/ui";

/** The Overlay root attribute holding the current Quality. */
export const QUALITY_ATTRIBUTE = "data-toy-quality";

/**
 * Writes `quality()` to the Overlay root's {@link QUALITY_ATTRIBUTE} every flush it changed;
 * returns a stop that removes the attribute again (idempotent).
 */
export function writeQualityAttribute(ui: UiRuntime, quality: () => QualityLevel): () => void {
  let stopped = false;
  let written: string | null = null;
  const root = () => ui.layer("modal")?.parentElement ?? null;
  const write = () => {
    const element = root();
    if (stopped || element === null) return;
    written = quality();
    element.setAttribute(QUALITY_ATTRIBUTE, written);
  };
  const check = () => {
    if (stopped) return;
    if (quality() !== written) ui.schedule.write(write);
    ui.schedule.read(check);
  };
  ui.schedule.read(check);
  return () => {
    if (stopped) return;
    stopped = true;
    if (written !== null) root()?.removeAttribute(QUALITY_ATTRIBUTE);
  };
}
