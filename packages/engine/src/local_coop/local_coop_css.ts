/**
 * The co-op style sheet (M20 contract §10.2–10.4; lazy): how the Player number chip of a HUD
 * panel, the Player badges over the Characters, the reconnect prompt and the off-screen arrows
 * look. It lives in the lazy co-op chunk, so single-Player Games load none of it, and is added
 * as one `<style data-toyart-local-coop>` while the co-op runtime is installed.
 *
 * Every selector is prefixed with `[data-toyart-overlay]` (ADR 0022). The chips draw their
 * number in `--toy-color-panel` on the Player Colour, a pair the Player Colours keep at 3:1 or
 * more (§10.1). Games restyle the classes with more specific selectors. Text sizes follow the Text
 * Scale (`--toy-text-scale`, M18 §13.3).
 *
 * @module
 */

import type { UiDocument } from "@toyart/ui";

/** The overlay prefix every rule starts with. */
const O = "[data-toyart-overlay]";

/** The co-op rules (class names are API: `.toy-player-hud`, `-number`, `-badge`, `-prompt`, `.toy-offscreen-arrow`). */
export const LOCAL_COOP_CSS: string = `${O} .toy-player-hud {
  display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.5rem;
}
${O} .toy-player-number, ${O} .toy-player-badge, ${O} .toy-offscreen-arrow {
  box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
  min-width: 2.25em; padding: 0.15em 0.55em; border-radius: 999px;
  border: 2px solid var(--toy-color-panel); box-shadow: var(--toy-shadow-soft);
  color: var(--toy-color-panel); font-family: var(--toy-font-display, system-ui, sans-serif);
  font-weight: 700; font-size: calc(max(14px, 0.875rem) * var(--toy-text-scale, 1)); line-height: 1.2; white-space: nowrap;
}
${O} .toy-player-badge { translate: -50% -100%; pointer-events: none; }
${O} .toy-player-prompt {
  margin: 0; padding: 0.25em 0.6em; border-radius: var(--toy-radius-m, 10px);
  background: var(--toy-color-panel); font-weight: 700; font-size: var(--toy-text-min);
}
${O} .toy-offscreen-arrow { width: 2.25rem; height: 2.25rem; min-width: 0; padding: 0; pointer-events: none; }
${O} .toy-offscreen-arrow::after {
  content: ""; position: absolute; left: calc(100% - 3px); top: 50%; width: 0.75rem; height: 1.1rem;
  translate: 0 -50%; background: inherit; clip-path: polygon(0 0, 100% 50%, 0 100%);
}
`;

/** Adds the co-op style sheet to `document` once; returns its removal. */
export function mountLocalCoopCss(document: UiDocument): () => void {
  const body = document.body;
  if (body === null || document.querySelectorAll("style[data-toyart-local-coop]").length > 0) {
    return () => {};
  }
  const style = document.createElement("style");
  style.setAttribute("data-toyart-local-coop", "");
  style.textContent = LOCAL_COOP_CSS;
  body.append(style);
  return () => style.remove();
}
