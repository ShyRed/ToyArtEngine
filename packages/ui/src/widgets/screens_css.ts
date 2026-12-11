/**
 * The rules of the default Screens v2 (UI-22, M22 contract §2.3, §13): the title over its
 * backdrop, the pause dim and blur, the settings side panel with its preview card, and the Screen
 * motion. The engine's default Screens add one `<style data-toyart-screens>` to the Overlay root
 * when the first of them mounts, so a Game without them never ships these rules.
 *
 * Rules the M22 invariants fix:
 *
 * - motion animates `transform` and `opacity` only; with reduced motion it becomes a 120 ms
 *   opacity fade (invariant 4);
 * - the pause blur (`backdrop-filter`, {@link PAUSE_BLUR_PX}) applies at `medium` and above only:
 *   the engine writes the Quality to `data-toy-quality` on the Overlay root (invariant 5);
 * - every control keeps the touch minimum (`--toy-touch-min`, §13.4); on phones (< 600 CSS px)
 *   the title and the settings panel take the full width and the preview card collapses.
 *
 * Colours come from the semantic Design Tokens only (§3.1; `transparent` is no literal colour).
 *
 * @module
 */

import type { UiRuntime } from "../ui_runtime.ts";

/** The overlay prefix every rule starts with (as in `BASE_CSS`). */
const O = "[data-toyart-overlay]";
/** The pause backdrop blur at `medium` Quality and above, CSS px (TUNED). */
export const PAUSE_BLUR_PX = 6;
/** Below this viewport width the Screens use the phone layout, CSS px. */
export const SCREENS_PHONE_MAX_WIDTH_PX = 600;
/** easeOutBack (principles.md §11.2) unless the token is defined. */
const BACK = "var(--toy-ease-out-back, cubic-bezier(0.34, 1.56, 0.64, 1))";
/** The least share of the view the title's menu plate takes (§13.2); it widens to 20 rem × Text Scale. */
const TITLE_WIDTH = "40%";
/**
 * Where the title plate's gradient starts to fade: the end of its content box, so every heading
 * and menu label sits on the opaque panel colour (its contrast pairs hold) and only the right
 * padding fades into the backdrop.
 */
const TITLE_OPAQUE_UNTIL = "calc(100% - var(--toy-space-6, 24px))";
/** The share of the view the settings side panel takes; the rest stays undimmed (§13.3). */
const SETTINGS_WIDTH = "55%";

const TITLE = `${O} .toy-screen.toy-title {
  place-self: stretch start; box-sizing: border-box; height: 100%; max-height: 100%;
  width: max(${TITLE_WIDTH}, min(calc(20rem * var(--toy-text-scale, 1)), 100%)); max-width: 100%;
  display: flex; flex-direction: column; justify-content: center; gap: var(--toy-space-5, 20px);
  padding: var(--toy-space-8, 40px) var(--toy-space-6, 24px); border: 0; border-radius: 0; box-shadow: none;
  background: linear-gradient(90deg, var(--toy-color-panel) ${TITLE_OPAQUE_UNTIL}, transparent);
}
${O} .toy-title .toy-heading {
  font-size: var(--toy-text-xxl, calc(40px * var(--toy-text-scale, 1))); line-height: 1.1; margin: 0;
}
${O} .toy-title .toy-menu-list { max-width: calc(18rem * var(--toy-text-scale, 1)); }
${O} .toy-backdrop:has(+ .toy-title--live), ${O} .toy-backdrop:has(+ .toy-title--still) { background: transparent; }
${O} .toy-backdrop:has(+ .toy-title--none) { background: var(--toy-color-panel); }
${O} .toy-title--none { background: var(--toy-color-panel); }
${O} .toy-screen.toy-title[data-toy-state="entering"], ${O} .toy-screen.toy-title[data-toy-state="active"] {
  animation: toy-title-in var(--toy-motion-slow, 360ms) ${BACK} both;
}
@keyframes toy-title-in { from { opacity: 0; transform: translateX(-24px); } to { opacity: 1; transform: none; } }
`;

const PAUSE = `${O} .toy-backdrop:has(+ .toy-pause) { background: var(--toy-color-backdrop); }
${O}[data-toy-quality="medium"] .toy-backdrop:has(+ .toy-pause),
${O}[data-toy-quality="high"] .toy-backdrop:has(+ .toy-pause),
${O}[data-toy-quality="ultra"] .toy-backdrop:has(+ .toy-pause) { backdrop-filter: blur(${PAUSE_BLUR_PX}px); }
${O}[data-toy-quality="low"] .toy-backdrop { backdrop-filter: none; }
${O} .toy-pause { min-width: min(calc(20rem * var(--toy-text-scale, 1)), 100%); }
`;

const SETTINGS = `${O} .toy-screen.toy-settings--side {
  place-self: stretch start; box-sizing: border-box; height: 100%; max-height: 100%;
  width: ${SETTINGS_WIDTH}; max-width: 100%; display: flex; flex-direction: column; gap: var(--toy-space-4, 16px);
  border-radius: 0 var(--toy-radius-l, 16px) var(--toy-radius-l, 16px) 0;
}
${O} .toy-backdrop:has(+ .toy-settings--side) {
  background: linear-gradient(90deg, var(--toy-color-backdrop) ${SETTINGS_WIDTH}, transparent ${SETTINGS_WIDTH});
}
${O} .toy-screen:has(~ .toy-settings--side),
${O} .toy-backdrop:has(~ .toy-backdrop + .toy-settings--side) { visibility: hidden; }
${O} .toy-settings__panel { display: flex; flex-direction: column; gap: var(--toy-space-2, 8px); }
${O} .toy-settings__preview {
  display: flex; flex-direction: column; gap: var(--toy-space-2, 8px); padding: var(--toy-space-3, 12px);
  border-radius: var(--toy-radius-m, 12px); background: var(--toy-color-surface-raised, var(--toy-color-panel));
  border: var(--toy-border-width, 3px) solid var(--toy-color-border);
}
${O} .toy-settings__preview-toggle { display: none; }
${O} .toy-settings__preview-body { display: flex; flex-wrap: wrap; align-items: center; gap: var(--toy-space-3, 12px); }
${O} .toy-settings__preview-title { flex-basis: 100%; font-weight: 700; color: var(--toy-color-text-muted, var(--toy-color-text)); }
${O} .toy-settings__preview-counter {
  display: inline-flex; align-items: center; gap: var(--toy-space-2, 8px); padding: var(--toy-space-1, 4px) var(--toy-space-3, 12px);
  border-radius: 999px; background: var(--toy-hud-plate-bg, var(--toy-color-text)); color: var(--toy-hud-plate-fg, var(--toy-color-panel));
}
${O} .toy-settings__preview-counter > toy-icon { width: 1.2em; height: 1.2em; }
${O} .toy-settings__preview-line { flex-basis: 100%; margin: 0; padding: var(--toy-space-2, 8px) var(--toy-space-3, 12px); border-radius: var(--toy-radius-m, 12px); background: var(--toy-dialog-plate-bg, var(--toy-color-panel)); color: var(--toy-dialog-plate-fg, var(--toy-color-text)); }
${O} .toy-settings__preview-button { display: inline-flex; align-items: center; pointer-events: none; }
`;

const PHONE = `@media (max-width: ${SCREENS_PHONE_MAX_WIDTH_PX - 0.02}px) {
  ${O} .toy-screen.toy-title, ${O} .toy-screen.toy-settings--side { width: 100%; max-width: 100%; border-radius: 0; }
  ${O} .toy-screen.toy-title { background: var(--toy-color-panel); }
  ${O} .toy-backdrop:has(+ .toy-settings--side) { background: var(--toy-color-backdrop); }
  ${O} .toy-settings__preview-toggle { display: inline-flex; align-self: flex-start; }
  ${O} .toy-settings__preview[data-toy-collapsed="true"] .toy-settings__preview-body { display: none; }
}
`;

const REDUCED_MOTION =
  `${O}[data-toy-reduce-motion="true"] .toy-screen.toy-title[data-toy-state="entering"],
${O}[data-toy-reduce-motion="true"] .toy-screen.toy-title[data-toy-state="active"] { animation: toy-fade-in 120ms linear both; }
`;

/** The default Screens v2 rules (class names are API, documented in `packages/ui/README.md`). */
export const SCREENS_CSS: string = TITLE + PAUSE + SETTINGS + PHONE + REDUCED_MOTION;

/** Adds the Screens rules to the Overlay root once (a no-op before the Overlay is attached). */
export function ensureScreensCss(ui: UiRuntime): void {
  const document = ui.document;
  const root = ui.layer("modal")?.parentElement ?? null;
  if (document === null || root === null) return;
  if (root.querySelector("style[data-toyart-screens]") !== null) return;
  const style = document.createElement("style");
  style.setAttribute("data-toyart-screens", "");
  style.textContent = SCREENS_CSS;
  root.append(style);
}
