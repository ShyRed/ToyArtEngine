/**
 * The toasts v2 style sheet (UI-24, M22 contract §15.3, §2.3), mounted once by the first toast
 * (`<style data-toyart-css="toasts">`): the toast on `--toy-toast-bg` / `--toy-toast-fg`, its
 * sprite icon, a tone stripe per kind (`.toy-toast--success|warning|danger`), the entrance from
 * the slot edge (transform and opacity), the progress line of the time left (a `scaleX`
 * animation over `--toy-toast-duration`, paused by `data-toy-paused`), and the "+n" chip of queued toasts. Reduced motion fades toasts in over 120 ms and hides the moving
 * progress line. No literal colour (invariant 1).
 *
 * @module
 */

import type { UiRuntime } from "../ui_runtime.ts";
import { mountAreaCss } from "./area_css.ts";

/** The overlay prefix every rule starts with (as in `BASE_CSS`). */
const O = "[data-toyart-overlay]";
const BACK = "var(--toy-ease-out-back, cubic-bezier(0.34, 1.56, 0.64, 1))";
const TOAST_BG = "var(--toy-toast-bg, var(--toy-color-panel))";
const TOAST_FG = "var(--toy-toast-fg, var(--toy-color-text))";

/** The toast rules (class names are API, documented in `packages/ui/README.md`). */
export const TOASTS_CSS: string = `${O} .toy-toast {
  position: relative; display: flex; align-items: center; gap: var(--toy-space-2, 8px); overflow: hidden;
  background: ${TOAST_BG}; color: ${TOAST_FG};
  padding: var(--toy-space-2, 8px) var(--toy-space-4, 16px) calc(var(--toy-space-2, 8px) + 3px) var(--toy-space-3, 12px);
  animation: toy-toast-in var(--toy-motion-base, 220ms) ${BACK} both;
}
${O} .toy-toast { border-left: 6px solid var(--toy-color-primary); }
${O} .toy-toast--success { border-left-color: var(--toy-color-success); }
${O} .toy-toast--warning { border-left-color: var(--toy-color-warning); }
${O} .toy-toast--danger { border-left-color: var(--toy-color-danger); }
${O} .toy-toast__icon { display: inline-block; flex: none; width: 1.25em; height: 1.25em; margin: 0; color: currentColor; }
${O} .toy-toast__progress {
  position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: currentColor; opacity: 0.35;
  transform-origin: left center; animation: toy-toast-progress var(--toy-toast-duration, 3s) linear both;
}
${O} .toy-toast[data-toy-paused="true"] .toy-toast__progress { animation-play-state: paused; }
${O} .toy-toast-more {
  align-self: center; padding: 0 var(--toy-space-2, 8px); border-radius: 999px; font-weight: 700;
  background: ${TOAST_BG}; color: ${TOAST_FG}; border: var(--toy-border-width, 3px) solid var(--toy-color-border);
  font-variant-numeric: tabular-nums;
}
@keyframes toy-toast-in { from { opacity: 0; transform: translateY(100%); } to { opacity: 1; transform: none; } }
@keyframes toy-toast-progress { from { transform: scaleX(1); } to { transform: scaleX(0); } }
@keyframes toy-toast-fade { from { opacity: 0; } to { opacity: 1; } }
${O}[data-toy-reduce-motion="true"] .toy-toast { animation: toy-toast-fade 120ms linear both; }
${O}[data-toy-reduce-motion="true"] .toy-toast__progress { display: none; }
`;

/** Mounts {@link TOASTS_CSS} once per Overlay root. */
export function ensureToastsCss(ui: UiRuntime): void {
  mountAreaCss(ui, "toasts", TOASTS_CSS);
}
