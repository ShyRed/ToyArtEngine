/**
 * The High Contrast UI Theme variant (A11Y-08; M18 contract §13.5): pure, and loaded only when the
 * Player turns High Contrast on (`ui.theme.highContrast`, §2.3).
 *
 * From the current theme variables it derives a high-contrast set:
 *
 * - `panel` opaque near-white (OKLab L 0.985) when the current panel is light, else near-black
 *   (L 0.1); `text` the opposite extreme; `border` = `text`; both keep a trace of their hue;
 * - `primary`, `secondary`, `success`, `warning` and `danger` keep their hue, and their OKLab
 *   lightness moves away from their label (the extreme it contrasts with best) until the label on
 *   the fill reaches {@link HIGH_CONTRAST_LABEL_RATIO} (7:1); their `on-*` labels are that extreme;
 * - `focus` moves until it reaches {@link HIGH_CONTRAST_FOCUS_RATIO} on the panel;
 * - depth colours follow the new fills, `--toy-shadow-soft` is `none`, `--toy-border-width` at
 *   least 3 px. The 4 px focus ring is a rule of `BASE_CSS` under `data-toy-high-contrast`.
 *
 * @module
 */

import { hexToOklab, oklabToHex } from "@toyart/style";
import type { Hex } from "@toyart/core";
import { contrastRatio, depthHex, insideSrgb } from "./theme_colors.ts";

/** Smallest label-on-fill contrast of the variant (text on panel and every button label). */
export const HIGH_CONTRAST_LABEL_RATIO = 7;
/** Smallest focus-ring contrast on the panel. */
export const HIGH_CONTRAST_FOCUS_RATIO = 4.5;
/** Smallest `--toy-border-width` of the variant, in px. */
export const HIGH_CONTRAST_MIN_BORDER_PX = 3;

/** OKLab lightness of the light and the dark extreme. */
const LIGHT_L = 0.985;
const DARK_L = 0.1;
/** Most chroma the extremes keep of their source colour (a trace of hue). */
const EXTREME_CHROMA = 0.012;
/** Bisection steps of the lightness search (far below one 8-bit step). */
const SEARCH_STEPS = 24;

/** The fills whose labels must reach 7:1, with the label variable of each. */
const FILLS = [
  ["primary", "--toy-color-on-primary"],
  ["secondary", "--toy-color-on-secondary"],
  ["success", "--toy-color-on-success"],
  ["warning", "--toy-color-on-warning"],
  ["danger", "--toy-color-on-danger"],
] as const;

/** Fills with a `-depth` variant (as in `THEME_DEPTH_KEYS`). */
const DEPTH_KEYS = ["panel", "primary", "secondary", "success", "warning", "danger"] as const;

/** `hex` at lightness `lightness`, hue kept, chroma reduced into sRGB (gamut mapping). */
function withLightness(hex: string, lightness: number, maxChroma = Infinity): Hex {
  const [, a, b] = hexToOklab(hex);
  const chroma = Math.hypot(a, b);
  let scale = chroma > maxChroma ? maxChroma / chroma : 1;
  const scratch = new Float64Array(3);
  while (scale > 1e-3 && !insideSrgb(lightness, a * scale, b * scale, scratch)) scale *= 0.9;
  if (!insideSrgb(lightness, a * scale, b * scale, scratch)) scale = 0;
  return oklabToHex(lightness, a * scale, b * scale);
}

/**
 * `fill` moved in lightness away from `label` (toward `farL`) until `label` on it reaches `ratio`;
 * the smallest move that does (bisection), or the far end when none does.
 */
function contrastingFill(fill: string, label: Hex, farL: number, ratio: number): Hex {
  if (contrastRatio(fill, label) >= ratio) return fill.toUpperCase() as Hex;
  const startL = hexToOklab(fill)[0];
  let near = startL; // fails
  let far = farL; // assumed to pass
  for (let step = 0; step < SEARCH_STEPS; step++) {
    const middle = (near + far) / 2;
    if (contrastRatio(withLightness(fill, middle), label) >= ratio) far = middle;
    else near = middle;
  }
  return withLightness(fill, far);
}

/**
 * Pure: the high-contrast values for a set of theme variables (`themeVariables` output or the
 * writer's current values). Returns only the variables it changes.
 */
export function highContrastVariables(
  variables: Readonly<Record<string, string>>,
): Record<string, string> {
  const color = (key: string) => variables[`--toy-color-${key}`];
  const lightPanel = hexToOklab(color("panel"))[0] >= 0.5;
  const panel = withLightness(color("panel"), lightPanel ? LIGHT_L : DARK_L, EXTREME_CHROMA);
  const text = withLightness(color("text"), lightPanel ? DARK_L : LIGHT_L, EXTREME_CHROMA);
  const out: Record<string, string> = {
    "--toy-color-panel": panel,
    "--toy-color-text": text,
    "--toy-color-border": text,
    "--toy-shadow-soft": "none",
    "--toy-glyph-bg": panel,
  };
  for (const [key, labelVariable] of FILLS) {
    const fill = color(key);
    // The label is the extreme the fill contrasts with best; the fill moves away from it.
    const label = contrastRatio(fill, text) >= contrastRatio(fill, panel) ? text : panel;
    const farL = label === text ? (lightPanel ? LIGHT_L : DARK_L) : (lightPanel ? DARK_L : LIGHT_L);
    out[`--toy-color-${key}`] = contrastingFill(fill, label, farL, HIGH_CONTRAST_LABEL_RATIO);
    out[labelVariable] = label;
  }
  out["--toy-color-focus"] = contrastingFill(
    color("focus"),
    panel,
    lightPanel ? DARK_L : LIGHT_L,
    HIGH_CONTRAST_FOCUS_RATIO,
  );
  out["--toy-glyph-accent"] = out["--toy-color-primary"];
  for (const key of DEPTH_KEYS) {
    const [l, a, b] = hexToOklab(out[`--toy-color-${key}`]);
    out[`--toy-color-${key}-depth`] = depthHex(l, a, b);
  }
  const border = Number.parseFloat(variables["--toy-border-width"] ?? "0");
  out["--toy-border-width"] = `${Math.max(HIGH_CONTRAST_MIN_BORDER_PX, border || 0)}px`;
  return out;
}
