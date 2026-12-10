/**
 * `BASE_CSS` (M05 contract §4.3, §4.4): one `<style data-toyart-ui>` per Overlay root, every
 * selector prefixed with `[data-toyart-overlay]` so nothing leaks into the host page or the editor
 * (ADR 0022). The class names and custom properties are API (documented in `packages/ui/README.md`).
 *
 * - Layers: `world`, `hud`, `touch`, `fade` and `modal` cover the Overlay; `toast` (bottom center)
 *   and `dev` (top right) are content-sized stacks, so they never cover menu text below them.
 * - Safe areas: `--toy-safe-*` from `env(safe-area-inset-*)`; the `hud`, `modal` and `toast` layers
 *   pad by `max(var(--toy-gutter), var(--toy-safe-*))`; touch targets are at least 44 px.
 * - Motion uses easeOutBack; `[data-toy-reduce-motion="true"]` (settings folded with the media
 *   query) swaps scale and bounce for 120 ms opacity fades.
 * - Text sizes are root-relative with px floors; text wraps instead of overflowing.
 * - Text Scale (M18 §13.3): every text size is `calc(<size> * var(--toy-text-scale))` (the UI
 *   Theme writes the variable, 1..2), and so are the rem heights of buttons and rows and the rem
 *   widths of text panels; rows wrap and Screens scroll instead of clipping.
 * - High Contrast (M18 §13.5): under `[data-toy-high-contrast="true"]` the focus ring is 4 px and
 *   the backdrop is denser; the UI Theme swaps the colour variables.
 * - Toned toasts show an icon (`.toy-toast__icon`, M18 §13.2).
 * - A Screen without a panel (`.toy-screen:not(.toy-panel)`, such as the kit's dialogue choices)
 *   scrolls but has no padding, so a hovered button's scale (and its easeOutBack overshoot) at its
 *   edge would overflow and show scrollbars. 6 px of padding gives that growth room (a negative
 *   margin to cancel it would shrink the flex slot, and `max-height: 100%` would then clip).
 * - The root defines the Player Colours `--toy-player-1..4` (M20 §10.1).
 * - Design Tokens (M22 §3): the root carries the Game's static primitives and the semantic and
 *   component tiers (`tokensCss`); every rule here reads semantic or component tokens only and
 *   holds no literal colour (§3.4). Display text uses weight 800 (§4.2). `<toy-icon>` is a 1em
 *   square in `currentColor` (§5.3).
 *
 * @module
 */

import { localPlayerColorDeclarations } from "../local/local_player_colors.ts";
import { gamePrimitivesCss, tokensCss } from "../theme/tokens_css.ts";

/** Font weight of display text: headings, buttons, HUD numbers (M22 §4.2, TUNED). */
export const DISPLAY_FONT_WEIGHT = 800;

/** The overlay prefix every rule starts with. */
const O = "[data-toyart-overlay]";
/**
 * The self-drawn heart of `.toy-heart` (a 24 × 22 outline: two arcs and a point), used as a mask
 * so the fill follows `--toy-color-danger`; half hearts fill the left half.
 */
const HEART_MASK =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 22'%3E%3Cpath d='M12 21 2.6 11.6a5.9 5.9 0 0 1 9.4-7.4 5.9 5.9 0 0 1 9.4 7.4Z'/%3E%3C/svg%3E")`;
/** easeOutBack (principles.md §11.2). */
const BACK = "cubic-bezier(0.34, 1.56, 0.64, 1)";

const ROOT = `${O} {
  --toy-safe-top: env(safe-area-inset-top, 0px);
  --toy-safe-right: env(safe-area-inset-right, 0px);
  --toy-safe-bottom: env(safe-area-inset-bottom, 0px);
  --toy-safe-left: env(safe-area-inset-left, 0px);
  --toy-gutter: 12px;
  --toy-touch-min: 48px;
  --toy-text-scale: 1;
  --toy-text-min: calc(max(16px, 1rem) * var(--toy-text-scale) + var(--toy-text-boost));
${localPlayerColorDeclarations()}  font-family: var(--toy-font-body, system-ui, sans-serif);
  font-size: var(--toy-text-min);
  letter-spacing: var(--toy-letter-spacing);
  color: var(--toy-color-text);
  overflow-wrap: anywhere;
  hyphens: auto;
}
@media (pointer: coarse) {
  ${O} { --toy-text-min: calc(max(18px, 1.125rem) * var(--toy-text-scale) + var(--toy-text-boost)); }
}
@media (max-width: 399.98px) {
  ${O} { --toy-gutter: 8px; }
}
`;

const LAYERS = `${O} [data-toy-layer] { position: absolute; inset: 0; pointer-events: none; }
${O} [data-toy-layer="world"] { z-index: 1; overflow: hidden; }
${O} [data-toy-layer="world"] > * {
  position: absolute; left: 0; top: 0; pointer-events: auto; will-change: transform;
  transform: translate3d(var(--toy-anchor-x, 0px), var(--toy-anchor-y, 0px), 0);
}
${O} [data-toy-layer="hud"] { z-index: 2; }
${O} [data-toy-layer="touch"] { z-index: 3; }
${O} [data-toy-layer="fade"] { z-index: 4; }
${O} [data-toy-layer="modal"] { z-index: 5; display: grid; place-items: center; }
${O} [data-toy-layer="modal"] > :not(.toy-backdrop) { grid-area: 1 / 1; }
${O} [data-toy-layer="toast"] {
  z-index: 6; inset: auto auto 0 50%; transform: translateX(-50%);
  width: max-content; max-width: min(calc(24rem * var(--toy-text-scale)), 100% - 2 * var(--toy-gutter));
}
${O} [data-toy-layer="dev"] {
  z-index: 7; inset: max(var(--toy-gutter), var(--toy-safe-top)) max(var(--toy-gutter), var(--toy-safe-right)) auto auto;
  max-height: 100%; overflow-y: auto; display: flex; flex-direction: column; gap: 8px;
}
${O} [data-toy-layer="dev"]:empty { display: none; }
${O} [data-toy-layer="editor"] { z-index: 8; }
${O} [data-toy-layer="editor"]:empty { display: none; }
${O} [data-toy-slot] > * { pointer-events: auto; }
${O} .toy-slots, ${O} [data-toy-layer="modal"], ${O} [data-toy-layer="toast"] {
  box-sizing: border-box;
  padding: max(var(--toy-gutter), var(--toy-safe-top)) max(var(--toy-gutter), var(--toy-safe-right))
    max(var(--toy-gutter), var(--toy-safe-bottom)) max(var(--toy-gutter), var(--toy-safe-left));
}
${O}[data-toy-touch-controls="true"] .toy-slots {
  padding-bottom: calc(max(var(--toy-gutter), var(--toy-safe-bottom)) + 168px);
}
${O} .toy-slots {
  display: grid; gap: var(--toy-gutter);
  grid-template: auto 1fr auto / minmax(0, 1fr) fit-content(40%) minmax(0, 1fr);
}
${O} .toy-slots > [data-toy-slot] { display: flex; flex-direction: column; gap: 8px; min-width: 0; min-height: 0; }
${O} [data-toy-slot$="left"] { align-items: flex-start; }
${O} [data-toy-slot$="right"] { align-items: flex-end; }
${O} [data-toy-slot="top"], ${O} [data-toy-slot="center"], ${O} [data-toy-slot="bottom"] { align-items: center; }
${O} [data-toy-slot="left"], ${O} [data-toy-slot="center"], ${O} [data-toy-slot="right"] { justify-content: center; }
${O} [data-toy-slot^="bottom"] { justify-content: flex-end; }
${O} [data-toy-slot="toast"] { display: flex; flex-direction: column; gap: 8px; align-items: center; }
${O} .toy-visually-hidden {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden;
  clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; border: 0;
}
`;

const SURFACES = `${O} .toy-panel {
  box-sizing: border-box; background: var(--toy-panel-bg); color: var(--toy-panel-fg);
  border: var(--toy-border-width, 3px) solid var(--toy-panel-border);
  border-radius: var(--toy-radius-l, 16px); box-shadow: var(--toy-shadow-soft); padding: 1rem;
}
${O} .toy-heading { font-family: var(--toy-font-display, system-ui, sans-serif); font-weight: ${DISPLAY_FONT_WEIGHT}; font-size: calc(max(24px, 1.5rem) * var(--toy-text-scale)); margin: 0 0 0.75rem; }
${O} .toy-text { font-size: var(--toy-text-min); line-height: 1.4; }
${O} .toy-hud-text {
  font-family: var(--toy-font-display, system-ui, sans-serif); font-weight: ${DISPLAY_FONT_WEIGHT}; color: var(--toy-color-panel);
  -webkit-text-stroke: 3px var(--toy-color-text); paint-order: stroke fill;
}
${O} .toy-hud-text toy-glyph { color: var(--toy-color-text); -webkit-text-stroke: 0; }
${O} .toy-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; }
${O} .toy-dialog__actions { flex-direction: row; flex-wrap: wrap; justify-content: flex-end; }
${O} .toy-backdrop {
  position: absolute; inset: 0; pointer-events: auto;
  background: var(--toy-color-backdrop);
}
${O} .toy-screen {
  position: relative; box-sizing: border-box; max-width: min(calc(32rem * var(--toy-text-scale)), 40rem, 100%); max-height: 100%;
  overflow-y: auto; pointer-events: auto;
}
${O} .toy-screen:not(.toy-panel) { padding: 6px; }
${O} .toy-screen[data-toy-state="entering"], ${O} .toy-screen[data-toy-state="active"] { animation: toy-pop-in 220ms ${BACK} both; }
${O} .toy-screen[data-toy-state="leaving"] { animation: toy-pop-out 160ms ease-in both; }
@keyframes toy-pop-in { from { opacity: 0; transform: translateY(8px) scale(0.9); } to { opacity: 1; transform: none; } }
@keyframes toy-pop-out { from { opacity: 1; transform: none; } to { opacity: 0; transform: scale(0.9); } }
@keyframes toy-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes toy-fade-out { from { opacity: 1; } to { opacity: 0; } }
${O} .toy-dialog { min-width: min(calc(20rem * var(--toy-text-scale)), 100%); }
${O} .toy-toast { position: relative; padding-left: calc(1rem + 6px); border-left: 6px solid var(--toy-color-primary); }
${O} .toy-toast--success { border-left-color: var(--toy-color-success); }
${O} .toy-toast--warning { border-left-color: var(--toy-color-warning); }
${O} .toy-toast--danger { border-left-color: var(--toy-color-danger); }
${O} .toy-toast__icon { display: inline-block; min-width: 1em; margin-right: 0.4em; font-weight: 700; text-align: center; }
${O} .toy-bubble { max-width: min(calc(16rem * var(--toy-text-scale)), 80vw); padding: 0.5rem 0.75rem; border-radius: var(--toy-radius-m, 12px); }
${O} .toy-conflict { color: var(--toy-color-text); font-weight: 700; }
${O} .toy-loading { min-width: min(calc(18rem * var(--toy-text-scale)), 100%); text-align: center; }
${O} .toy-loading__bar, ${O} .toy-bar {
  box-sizing: border-box; height: 1rem; border-radius: 999px; overflow: hidden;
  background: var(--toy-color-panel); border: var(--toy-border-width, 3px) solid var(--toy-color-border);
}
${O} .toy-counter, ${O} .toy-hearts, ${O} .toy-timer, ${O} .toy-objective { display: inline-flex; align-items: center; gap: 0.4rem; }
${O} .toy-hearts { filter: drop-shadow(0 2px 0 var(--toy-color-text)); }
${O} .toy-heart {
  display: inline-block; width: 1.6em; height: 1.45em; --toy-heart-color: var(--toy-color-danger);
  background: var(--toy-heart-color);
  -webkit-mask: ${HEART_MASK} center / contain no-repeat; mask: ${HEART_MASK} center / contain no-repeat;
}
${O} .toy-heart[data-fill="half"] {
  background: linear-gradient(90deg, var(--toy-heart-color) 50%, color-mix(in srgb, var(--toy-heart-color) 35%, transparent) 50%);
}
${O} .toy-heart[data-fill="empty"] { opacity: 0.35; }
${O} .toy-minimap { border-radius: var(--toy-radius-m, 12px); overflow: hidden; }
${O}[data-toy-device="keyboardMouse"] .toy-hint--gamepad, ${O}[data-toy-device="keyboardMouse"] .toy-hint--touch,
${O}[data-toy-device="gamepad"] .toy-hint--keyboard, ${O}[data-toy-device="gamepad"] .toy-hint--touch,
${O}[data-toy-device="touch"] .toy-hint--keyboard, ${O}[data-toy-device="touch"] .toy-hint--gamepad { display: none; }
${O} toy-glyph { display: inline-block; height: var(--toy-glyph-size, 1.5em); width: auto; vertical-align: middle; }
${O} toy-glyph > svg { height: 100%; width: auto; display: block; }
${O} toy-icon { display: inline-block; width: 1em; height: 1em; flex: none; vertical-align: -0.125em; color: inherit; }
${O} toy-icon > svg { display: block; width: 100%; height: 100%; }
`;

const CONTROLS =
  `${O} .toy-button, ${O} .toy-icon-button, ${O} .toy-stepper__previous, ${O} .toy-stepper__next {
  box-sizing: border-box; min-width: max(44px, var(--toy-touch-min));
  min-height: max(44px, var(--toy-touch-min), calc(2.75rem * var(--toy-text-scale)));
  font: inherit; font-family: var(--toy-font-display, system-ui, sans-serif); font-weight: ${DISPLAY_FONT_WEIGHT};
  font-size: calc(max(20px, 1.25rem) * var(--toy-text-scale)); letter-spacing: var(--toy-letter-spacing); cursor: pointer;
  border: var(--toy-border-width, 3px) solid var(--toy-button-border); border-radius: var(--toy-radius-m, 12px);
  background: var(--toy-button-bg); color: var(--toy-button-fg); padding: 0.25rem 1rem;
  box-shadow: 0 var(--toy-depth, 4px) 0 var(--toy-button-depth);
  transition: transform 120ms ${BACK}, box-shadow 60ms ease-out;
}
${O} .toy-button--primary { --toy-button-bg: var(--toy-color-primary); --toy-button-fg: var(--toy-color-on-primary); --toy-button-depth: var(--toy-color-primary-depth); }
${O} .toy-button--secondary { --toy-button-bg: var(--toy-color-secondary); --toy-button-fg: var(--toy-color-on-secondary); --toy-button-depth: var(--toy-color-secondary-depth); }
${O} .toy-button--danger { --toy-button-bg: var(--toy-color-danger); --toy-button-fg: var(--toy-color-on-danger); --toy-button-depth: var(--toy-color-danger-depth); }
${O} .toy-button:hover, ${O} .toy-icon-button:hover { transform: scale(1.04); }
${O} .toy-button:active, ${O} .toy-icon-button:active { transform: translateY(var(--toy-depth, 4px)); box-shadow: none; transition-duration: 60ms; }
${O} .toy-icon-button { border-radius: 999px; padding: 0; display: inline-grid; place-items: center; }
${O} .toy-pause-button { width: 48px; height: 48px; display: none; }
${O}[data-toy-device="touch"] .toy-pause-button { display: inline-grid; }
${O} .toy-stepper {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem;
  min-height: max(44px, calc(2.75rem * var(--toy-text-scale))); border-radius: var(--toy-radius-m, 12px);
}
${O} .toy-stepper > .toy-text { margin-right: auto; }
${O} .toy-stepper__control {
  box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
  min-width: max(44px, calc(6rem * var(--toy-text-scale))); min-height: max(44px, calc(2.75rem * var(--toy-text-scale)));
  padding: 0 0.25rem; border-radius: var(--toy-radius-m, 12px);
}
${O} .toy-stepper__value { flex: 1; text-align: center; font-weight: 700; }
@media (max-width: 399.98px) {
  ${O} .toy-stepper { flex-wrap: wrap; justify-content: center; }
  ${O} .toy-stepper > .toy-text { flex-basis: 100%; margin-right: 0; }
}
${O} :focus-visible, ${O} .toy-focus-ring:focus { outline: var(--toy-focus-ring-width) solid var(--toy-focus-ring-color); outline-offset: var(--toy-focus-ring-offset); transition: none; }
`;

/** Subtitles (`ui.subtitles`) and Sound Cue Indicators (`ui.soundCues`), M14 §14.2, §14.3. */
const CAPTIONS = `${O} .toy-subtitles {
  --toy-subtitle-bg-opacity: 0.6; --toy-subtitle-scale: 1.35;
  display: flex; flex-direction: column; align-items: center; gap: 0.25em; max-width: min(40rem, 100%);
  font-size: calc(var(--toy-text-min) * var(--toy-subtitle-scale)); line-height: 1.35; text-align: center;
}
${O} [data-toy-slot] > .toy-subtitles { pointer-events: none; }
${O} .toy-subtitles--small { --toy-subtitle-scale: 1; }
${O} .toy-subtitles--large { --toy-subtitle-scale: 1.75; }
${O} .toy-subtitles__line {
  padding: 0.1em 0.5em; border-radius: var(--toy-radius-s, 6px); color: var(--toy-color-caption-fg); text-shadow: 0 1px 2px var(--toy-color-caption-bg);
  background: color-mix(in srgb, var(--toy-color-caption-bg) calc(var(--toy-subtitle-bg-opacity) * 100%), transparent); animation: toy-subtitle-in 180ms ease-out both;
}
${O} .toy-subtitles__line--sound { font-style: italic; }
${O} .toy-subtitles__speaker { font-weight: 700; margin-right: 0.3em; }
${O} .toy-subtitles [hidden], ${O} .toy-sound-cue[hidden] { display: none; }
@keyframes toy-subtitle-in { from { opacity: 0; transform: translateY(0.4em); } to { opacity: 1; transform: none; } }
${O} .toy-sound-cues { position: absolute; inset: 0; pointer-events: none; }
${O} .toy-sound-cue {
  position: absolute; left: var(--toy-cue-x, 50%); top: var(--toy-cue-y, 8%); transform: translate(-50%, -50%);
  display: flex; flex-direction: column; align-items: center; gap: 0.2rem; transition: opacity 300ms ease-out;
}
${O} .toy-sound-cue[data-toy-state="leaving"] { opacity: 0; }
${O} .toy-sound-cue__arrow {
  width: 0; height: 0; border: solid transparent; border-width: 0 0.7em 1.1em;
  border-bottom-color: var(--toy-color-primary); transform: rotate(var(--toy-cue-angle, 0deg));
  filter: drop-shadow(0 2px 0 var(--toy-color-text));
}
${O} .toy-sound-cue__label {
  font-weight: 700; padding: 0.1em 0.5em; border-radius: 999px;
  background: var(--toy-color-panel); color: var(--toy-color-text);
}
`;

const REDUCED_MOTION =
  `${O}[data-toy-reduce-motion="true"] .toy-subtitles__line { animation: toy-fade-in 120ms linear both; }
${O}[data-toy-reduce-motion="true"] .toy-sound-cue { transition: none; }
${O}[data-toy-reduce-motion="true"] .toy-screen[data-toy-state="entering"],
${O}[data-toy-reduce-motion="true"] .toy-screen[data-toy-state="active"] { animation: toy-fade-in 120ms linear both; }
${O}[data-toy-reduce-motion="true"] .toy-screen[data-toy-state="leaving"] { animation: toy-fade-out 120ms linear both; }
${O}[data-toy-reduce-motion="true"] .toy-button:hover, ${O}[data-toy-reduce-motion="true"] .toy-icon-button:hover { transform: none; }
${O}[data-toy-reduce-motion="true"] .toy-button, ${O}[data-toy-reduce-motion="true"] .toy-icon-button { transition: opacity 120ms linear; }
`;

/** The base style sheet of the Overlay (text of one `<style>` element). */
export const BASE_CSS: string = gamePrimitivesCss(O) + tokensCss(O) + ROOT + LAYERS + SURFACES +
  CONTROLS + CAPTIONS + REDUCED_MOTION;
