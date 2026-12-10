/**
 * The High Contrast UI Theme variant (A11Y-08; M18 contract §13.5): pure, and loaded only when the
 * Player turns High Contrast on (`ui.theme.highContrast`, §2.3).
 *
 * From the current theme primitives (`--toy-p-*`, M22 §3.2) it derives a high-contrast set:
 *
 * - `panel` opaque near-white (OKLab L 0.985) when the current panel is light, else near-black
 *   (L 0.1); `text` the opposite extreme; `border` = `text`; both keep a trace of their hue;
 * - `primary`, `secondary`, `success`, `warning` and `danger` keep their hue, and their OKLab
 *   lightness moves away from their label (the extreme it contrasts with best) until the label on
 *   the fill reaches {@link HIGH_CONTRAST_LABEL_RATIO} (7:1); their `on-*` labels are that extreme;
 * - `focus` moves until it reaches {@link HIGH_CONTRAST_FOCUS_RATIO} on the panel;
 * - depth colours follow the new fills, the M22 derived primitives (surfaces, muted text,
 *   selection, axes) follow the new panel, text and fills, `--toy-p-shadow-soft` is `none`,
 *   `--toy-p-border-width` at least 3 px. The 4 px focus ring is a token rule of `tokens_css.ts`
 *   under `data-toy-high-contrast`.
 *
 * @module
 */

import { hexToOklab } from "@toyart/style";
import { contrastingFill, contrastRatio, depthHex, withLightness } from "./theme_colors.ts";
import { DERIVED_PRIMITIVE_KEYS, derivedPrimitives } from "./theme_derived.ts";

/** Smallest label-on-fill contrast of the variant (text on panel and every button label). */
export const HIGH_CONTRAST_LABEL_RATIO = 7;
/** Smallest focus-ring contrast on the panel. */
export const HIGH_CONTRAST_FOCUS_RATIO = 4.5;
/** Smallest `--toy-p-border-width` of the variant, in px. */
export const HIGH_CONTRAST_MIN_BORDER_PX = 3;

/** OKLab lightness of the light and the dark extreme. */
const LIGHT_L = 0.985;
const DARK_L = 0.1;
/** Most chroma the extremes keep of their source colour (a trace of hue). */
const EXTREME_CHROMA = 0.012;

/** The fills whose labels must reach 7:1, with the label primitive of each. */
const FILLS = [
  ["primary", "--toy-p-on-primary"],
  ["secondary", "--toy-p-on-secondary"],
  ["success", "--toy-p-on-success"],
  ["warning", "--toy-p-on-warning"],
  ["danger", "--toy-p-on-danger"],
] as const;

/** Fills with a `-depth` variant (as in `THEME_DEPTH_KEYS`). */
const DEPTH_KEYS = ["panel", "primary", "secondary", "success", "warning", "danger"] as const;

/**
 * Pure: the high-contrast values for a set of theme primitives (`themeVariables` output or the
 * writer's current values). Returns only the primitives it changes.
 */
export function highContrastVariables(
  variables: Readonly<Record<string, string>>,
): Record<string, string> {
  const color = (key: string) => variables[`--toy-p-${key}`];
  const lightPanel = hexToOklab(color("panel"))[0] >= 0.5;
  const panel = withLightness(color("panel"), lightPanel ? LIGHT_L : DARK_L, EXTREME_CHROMA);
  const text = withLightness(color("text"), lightPanel ? DARK_L : LIGHT_L, EXTREME_CHROMA);
  const out: Record<string, string> = {
    "--toy-p-panel": panel,
    "--toy-p-text": text,
    "--toy-p-border": text,
    "--toy-p-shadow-soft": "none",
  };
  for (const [key, labelVariable] of FILLS) {
    const fill = color(key);
    // The label is the extreme the fill contrasts with best; the fill moves away from it.
    const label = contrastRatio(fill, text) >= contrastRatio(fill, panel) ? text : panel;
    const farL = label === text ? (lightPanel ? LIGHT_L : DARK_L) : (lightPanel ? DARK_L : LIGHT_L);
    out[`--toy-p-${key}`] = contrastingFill(fill, label, farL, HIGH_CONTRAST_LABEL_RATIO);
    out[labelVariable] = label;
  }
  out["--toy-p-focus"] = contrastingFill(
    color("focus"),
    panel,
    lightPanel ? DARK_L : LIGHT_L,
    HIGH_CONTRAST_FOCUS_RATIO,
  );
  for (const key of DEPTH_KEYS) {
    const [l, a, b] = hexToOklab(out[`--toy-p-${key}`]);
    out[`--toy-p-${key}-depth`] = depthHex(l, a, b);
  }
  const derived = derivedPrimitives({
    panel,
    text,
    focus: out["--toy-p-focus"],
    danger: out["--toy-p-danger"],
    success: out["--toy-p-success"],
    secondary: out["--toy-p-secondary"],
  });
  for (const key of DERIVED_PRIMITIVE_KEYS) out[`--toy-p-${key}`] = derived[key];
  const border = Number.parseFloat(variables["--toy-p-border-width"] ?? "0");
  out["--toy-p-border-width"] = `${Math.max(HIGH_CONTRAST_MIN_BORDER_PX, border || 0)}px`;
  return out;
}
