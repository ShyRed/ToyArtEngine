/**
 * The HUD kit v2 style sheet (UI-23, M22 contract §14, §2.3), mounted once by the first HUD widget
 * (`<style data-toyart-css="hud">`):
 *
 * - Plates: `.toy-hud__plate` puts HUD text on `--toy-hud-plate-bg` / `--toy-hud-plate-fg`, so it
 *   meets 4.5:1 over any 3D view (`--toy-color-plate` / `--toy-color-on-plate` as fallbacks).
 * - Icons: `.toy-hud__icon` (a `<toy-icon>`), 1.25em, in the plate's text colour.
 * - Bars: the fill is a full-width strip scaled by `transform: scaleX(var(--toy-hud-fill))`; the
 *   registered token `--toy-hud-fill` transitions, never the width.
 * - Motion: `data-toy-motion="pulse|bump|shake-a|-b"` (alternating, `hud_motion.ts`) runs the
 *   one-shot keyframes; reduced motion swaps them for a 120 ms opacity blink and "reduce flashing"
 *   removes that blink. Only `transform` and `opacity` animate (invariant 4).
 * - Compact (`data-toy-compact="true"`): icon and value only, labels hidden.
 *
 * No literal colour (invariant 1): every colour is a token.
 *
 * @module
 */

import type { UiRuntime } from "../../ui_runtime.ts";
import { mountAreaCss } from "../area_css.ts";
import { HUD_BLINK_MS, HUD_PULSE_MS } from "./hud_motion.ts";

/** The overlay prefix every rule starts with (as in `BASE_CSS`). */
const O = "[data-toyart-overlay]";
/** easeOutBack (principles §11.2), through its token. */
const BACK = "var(--toy-ease-out-back, cubic-bezier(0.34, 1.56, 0.64, 1))";
const PLATE_BG = "var(--toy-hud-plate-bg, var(--toy-color-plate, var(--toy-color-text)))";
const PLATE_FG = "var(--toy-hud-plate-fg, var(--toy-color-on-plate, var(--toy-color-panel)))";
/**
 * The self-drawn heart of `.toy-heart` (a 24 × 22 outline: two arcs and a point), used as a mask
 * so the fill follows `--toy-color-danger` and half hearts can fill the left half (a stroke icon
 * cannot be half filled).
 */
const HEART_MASK =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 22'%3E%3Cpath d='M12 21 2.6 11.6a5.9 5.9 0 0 1 9.4-7.4 5.9 5.9 0 0 1 9.4 7.4Z'/%3E%3C/svg%3E")`;

const PLATES = `${O} .toy-hud__plate {
  box-sizing: border-box; display: inline-flex; align-items: center; gap: var(--toy-space-2, 8px);
  padding: var(--toy-space-1, 4px) var(--toy-space-3, 12px); border: 0; border-radius: 999px;
  background: ${PLATE_BG}; color: ${PLATE_FG}; box-shadow: none;
  font-family: var(--toy-font-display, system-ui, sans-serif); font-weight: 800;
  font-size: var(--toy-text-m, calc(18px * var(--toy-text-scale, 1)));
  font-variant-numeric: tabular-nums;
}
${O} .toy-hud__plate.toy-hud-text { -webkit-text-stroke: 0; }
${O} .toy-objective.toy-hud__plate { border-radius: var(--toy-radius-m, 12px); font-weight: 700; }
${O} .toy-minimap.toy-hud__plate { position: relative; display: block; padding: var(--toy-space-1, 4px); border-radius: var(--toy-radius-m, 12px); }
${O} .toy-minimap > .toy-hud__icon { position: absolute; top: var(--toy-space-2, 8px); left: var(--toy-space-2, 8px); }
${O} .toy-hud__icon { display: inline-block; flex: none; width: 1.25em; height: 1.25em; color: ${PLATE_FG}; }
${O} .toy-hud__value { display: inline-block; }
${O} .toy-hud__compact-value { display: none; }
${O} [data-toy-compact="true"] .toy-hud__label { display: none; }
${O} .toy-counter[data-toy-compact="true"]:has(.toy-hud__icon) .toy-counter__value { display: none; }
${O} .toy-counter[data-toy-compact="true"]:has(.toy-hud__icon) .toy-hud__compact-value { display: inline-block; }
`;

const BARS =
  `${O} .toy-bar-row { display: inline-flex; align-items: center; gap: var(--toy-space-2, 8px); }
${O} .toy-bar-row .toy-bar { flex: 1; min-width: calc(6rem * var(--toy-text-scale, 1)); }
${O} .toy-bar { position: relative; background: var(--toy-color-surface-sunken, var(--toy-color-panel)); }
${O} .toy-bar__fill {
  width: 100%; height: 100%; transform-origin: left center; transform: scaleX(var(--toy-hud-fill, 0));
  background: var(--toy-color-primary); transition: --toy-hud-fill ${HUD_PULSE_MS}ms var(--toy-ease-snappy, ease-out);
}
${O} .toy-bar--success .toy-bar__fill { background: var(--toy-color-success); }
${O} .toy-bar--warning .toy-bar__fill { background: var(--toy-color-warning); }
${O} .toy-bar--danger .toy-bar__fill { background: var(--toy-color-danger); }
${O}[data-toy-reduce-motion="true"] .toy-bar__fill { transition: none; }
`;

const HEARTS =
  `${O} .toy-hearts { display: inline-flex; align-items: center; gap: 2px; filter: none; }
${O} .toy-heart {
  display: inline-block; width: 1.6em; height: 1.45em; --toy-heart-color: var(--toy-color-danger);
  background: var(--toy-heart-color);
  -webkit-mask: ${HEART_MASK} center / contain no-repeat; mask: ${HEART_MASK} center / contain no-repeat;
}
${O} .toy-heart[data-fill="half"] {
  background: linear-gradient(90deg, var(--toy-heart-color) 50%, color-mix(in srgb, var(--toy-heart-color) 35%, transparent) 50%);
}
${O} .toy-heart[data-fill="empty"] { opacity: 0.35; }
${O} [data-toy-compact="true"] .toy-heart { width: 1.2em; height: 1.1em; }
`;

/** Keyframes come in identical `-a`/`-b` pairs, so alternating the attribute restarts them. */
const keyframes = (name: string, body: string) =>
  `@keyframes toy-hud-${name}-a { ${body} }\n@keyframes toy-hud-${name}-b { ${body} }\n`;

const MOTION = keyframes("pulse", "50% { transform: scale(1.12); }") +
  keyframes("bump", "50% { transform: translateY(-4px); }") +
  keyframes(
    "shake",
    "17% { transform: translateX(-3px); } 33% { transform: translateX(3px); } 50% { transform: translateX(-3px); } 67% { transform: translateX(3px); } 83% { transform: translateX(-3px); }",
  ) +
  keyframes("blink", "50% { opacity: 0.35; }") +
  `${O} [data-toy-motion^="pulse-"] { animation: toy-hud-pulse-a ${HUD_PULSE_MS}ms ${BACK}; }
${O} [data-toy-motion="pulse-b"] { animation-name: toy-hud-pulse-b; }
${O} [data-toy-motion^="bump-"] { animation: toy-hud-bump-a ${HUD_PULSE_MS}ms ${BACK}; }
${O} [data-toy-motion="bump-b"] { animation-name: toy-hud-bump-b; }
${O} [data-toy-motion^="shake-"] { animation: toy-hud-shake-a ${HUD_PULSE_MS * 2}ms linear; }
${O} [data-toy-motion="shake-b"] { animation-name: toy-hud-shake-b; }
${O}[data-toy-reduce-motion="true"] [data-toy-motion$="-a"] { animation: toy-hud-blink-a ${HUD_BLINK_MS}ms linear; }
${O}[data-toy-reduce-motion="true"] [data-toy-motion$="-b"] { animation: toy-hud-blink-b ${HUD_BLINK_MS}ms linear; }
${O}[data-toy-reduce-motion="true"][data-toy-reduce-flashing="true"] [data-toy-motion] { animation: none; }
`;

/** The HUD kit v2 rules (class names are API, documented in `packages/ui/README.md`). */
export const HUD_CSS: string = PLATES + BARS + HEARTS + MOTION;

/** Mounts {@link HUD_CSS} once per Overlay root (after the attach when called before it). */
export function ensureHudCss(ui: UiRuntime): void {
  mountAreaCss(ui, "hud", HUD_CSS);
}
