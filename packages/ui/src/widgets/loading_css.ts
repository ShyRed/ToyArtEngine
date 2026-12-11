/**
 * The rules of the default loading view v2 (UI-22, M22 contract §13.3): the Level's display name,
 * the tip row with its icon, and the progress fill, on the semantic and component tokens (§3.1).
 * The first default view adds one `<style data-toyart-loading>` to the Overlay root, so a Game
 * with its own loading view never ships them. Motion is opacity only and stops with reduced
 * motion.
 *
 * @module
 */

import type { UiRuntime } from "../ui_runtime.ts";

/** The overlay prefix every rule starts with (as in `BASE_CSS`). */
const O = "[data-toyart-overlay]";

/** The loading view rules (class names are API, documented in `packages/ui/README.md`). */
export const LOADING_CSS: string =
  `${O} .toy-loading { display: flex; flex-direction: column; gap: var(--toy-space-3, 12px); width: min(calc(24rem * var(--toy-text-scale, 1)), 100%); }
${O} .toy-loading > .toy-heading { margin: 0; }
${O} .toy-loading__level { margin: 0; font-family: var(--toy-font-display, inherit); font-weight: 700; font-size: var(--toy-text-l, calc(22px * var(--toy-text-scale, 1))); }
${O} .toy-loading__level[hidden], ${O} .toy-loading__tip[hidden] { display: none; }
${O} .toy-loading__fill { height: 100%; width: 100%; transform: scaleX(var(--toy-bar-value, 0)); transform-origin: left center; background: var(--toy-color-primary); }
${O} .toy-loading__percent, ${O} .toy-loading__phase { margin: 0; color: var(--toy-color-text-muted, var(--toy-color-text)); }
${O} .toy-loading__tip {
  display: flex; align-items: flex-start; gap: var(--toy-space-2, 8px); margin: 0; text-align: left;
  padding: var(--toy-space-3, 12px); border-radius: var(--toy-radius-m, 12px);
  background: var(--toy-color-surface-sunken, var(--toy-color-panel)); color: var(--toy-color-text);
  animation: toy-loading-tip-in var(--toy-motion-base, 220ms) ease-out both;
}
${O} .toy-loading__tip > toy-icon { flex: none; width: 1.25em; height: 1.25em; color: var(--toy-color-accent, var(--toy-color-primary)); }
${O} .toy-loading__tip-label { flex: none; white-space: nowrap; font-weight: 700; margin-right: var(--toy-space-1, 4px); }
${O} .toy-loading__tip-text { flex: 1 1 auto; min-width: 0; }
@keyframes toy-loading-tip-in { from { opacity: 0; } to { opacity: 1; } }
${O}[data-toy-reduce-motion="true"] .toy-loading__tip { animation: none; }
`;

/** Adds the loading view rules to the Overlay root once (a no-op before the Overlay is attached). */
export function ensureLoadingCss(ui: UiRuntime): void {
  const document = ui.document;
  const root = ui.layer("modal")?.parentElement ?? null;
  if (document === null || root === null) return;
  if (root.querySelector("style[data-toyart-loading]") !== null) return;
  const style = document.createElement("style");
  style.setAttribute("data-toyart-loading", "");
  style.textContent = LOADING_CSS;
  root.append(style);
}
