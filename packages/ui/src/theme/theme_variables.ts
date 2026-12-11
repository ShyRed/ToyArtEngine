/**
 * The UI Theme variables (UI-09, M05 contract §6.1; M22 §3.2): every `--toy-p-*` primitive the
 * theme writer owns, and the pure mapping from a Style Preset's UI tokens to their values, derived
 * tokens included (depth colours in OKLCH with gamut mapping, contrast-picked label colours, the
 * ink-tinted soft shadow, and the M22 derived primitives of `theme_derived.ts`). The writer
 * (`theme_writer.ts`) produces the same strings per Frame from the evaluated Style Vector.
 *
 * Since M22 the writer writes the primitive tier only; `tokens_css.ts` defines every semantic
 * token (`--toy-color-panel`, `--toy-radius-m`, …) as `var()` of these primitives (ADR 0137).
 *
 * @module
 */

import { hexToOklab } from "@toyart/style";
import type { UiTokens } from "@toyart/style";
import { depthHex, halfPixel, pickOnColor, softShadow } from "./theme_colors.ts";
import { DERIVED_PRIMITIVE_KEYS, derivedPrimitives } from "./theme_derived.ts";

/** The colour keys of the UI tokens, in write order. */
export const THEME_COLOR_KEYS = [
  "panel",
  "border",
  "primary",
  "on-primary",
  "secondary",
  "on-secondary",
  "success",
  "warning",
  "danger",
  "text",
  "focus",
] as const;

/** One colour key of the UI tokens. */
export type ThemeColorKey = (typeof THEME_COLOR_KEYS)[number];

/** Colours that get a `-depth` variant (decorative depth shadows, exempt from contrast rules). */
export const THEME_DEPTH_KEYS = [
  "panel",
  "primary",
  "secondary",
  "success",
  "warning",
  "danger",
] as const satisfies readonly ThemeColorKey[];

/** Fills whose label colour is picked for contrast (`--toy-p-on-<key>`). */
export const THEME_ON_KEYS = [
  "danger",
  "success",
  "warning",
] as const satisfies readonly ThemeColorKey[];

/** The size primitives and their Style Vector channels, in write order. */
export const THEME_SIZE_VARIABLES = [
  ["--toy-p-radius-s", "ui.radius.s"],
  ["--toy-p-radius-m", "ui.radius.m"],
  ["--toy-p-radius-l", "ui.radius.l"],
  ["--toy-p-border-width", "ui.borderWidth"],
  ["--toy-p-depth", "ui.depth"],
] as const;

/** The font value while `readableFont` is on. */
export const READABLE_FONT = "var(--toy-font-readable)";
/** `--toy-p-letter-spacing` while `readableFont` is on (off: "normal"). */
export const READABLE_LETTER_SPACING = "0.02em";
/** `--toy-p-text-boost` (added to `--toy-text-min`) while `readableFont` is on (off: "0px"). */
export const READABLE_TEXT_BOOST = "2px";

/** The primitive of a UI token colour key (`--toy-p-<key>`). */
export const colorPrimitive = (key: string): string => `--toy-p-${key}`;

/** Every primitive the theme writer owns, in write order. */
export const UI_THEME_VARIABLES: readonly string[] = [
  ...THEME_COLOR_KEYS.map((key) => colorPrimitive(key)),
  ...THEME_DEPTH_KEYS.map((key) => `--toy-p-${key}-depth`),
  ...THEME_ON_KEYS.map((key) => `--toy-p-on-${key}`),
  ...DERIVED_PRIMITIVE_KEYS.map((key) => colorPrimitive(key)),
  ...THEME_SIZE_VARIABLES.map(([name]) => name),
  "--toy-p-shadow-soft",
  "--toy-p-font-display",
  "--toy-p-font-body",
  "--toy-p-letter-spacing",
  "--toy-p-text-boost",
];

/**
 * Pure: the primitive values for a set of UI tokens (tests, the editor, docs tooling), with
 * `readableFont` off. Keys are exactly {@link UI_THEME_VARIABLES}.
 */
export function themeVariables(tokens: Readonly<UiTokens>): Readonly<Record<string, string>> {
  const colors = tokens.colors;
  const values: Record<string, string> = {};
  for (const key of THEME_COLOR_KEYS) values[colorPrimitive(key)] = colors[key].toUpperCase();
  for (const key of THEME_DEPTH_KEYS) {
    const lab = hexToOklab(colors[key]);
    values[`--toy-p-${key}-depth`] = depthHex(lab[0], lab[1], lab[2]);
  }
  const text = colors.text.toUpperCase() as UiTokens["colors"]["text"];
  const panel = colors.panel.toUpperCase() as UiTokens["colors"]["panel"];
  for (const key of THEME_ON_KEYS) {
    values[`--toy-p-on-${key}`] = pickOnColor(colors[key], text, panel);
  }
  const derived = derivedPrimitives(colors);
  for (const key of DERIVED_PRIMITIVE_KEYS) values[colorPrimitive(key)] = derived[key];
  values["--toy-p-radius-s"] = halfPixel(tokens.radius.s);
  values["--toy-p-radius-m"] = halfPixel(tokens.radius.m);
  values["--toy-p-radius-l"] = halfPixel(tokens.radius.l);
  values["--toy-p-border-width"] = halfPixel(tokens.borderWidth);
  values["--toy-p-depth"] = halfPixel(tokens.depth);
  values["--toy-p-shadow-soft"] = softShadow(text);
  values["--toy-p-font-display"] = tokens.fontDisplay;
  values["--toy-p-font-body"] = tokens.fontBody;
  values["--toy-p-letter-spacing"] = "normal";
  values["--toy-p-text-boost"] = "0px";
  return values;
}
