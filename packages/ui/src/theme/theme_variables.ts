/**
 * The UI Theme variables (UI-09, M05 contract §6.1): every `--toy-*` custom property the theme
 * writer owns, and the pure mapping from a Style Preset's UI tokens to their values, derived tokens
 * included (depth colours in OKLCH with gamut mapping, contrast-picked label colours, the
 * ink-tinted soft shadow). The writer (`theme_writer.ts`) produces the same strings per Frame from
 * the evaluated Style Vector.
 *
 * @module
 */

import { hexToOklab } from "@toyart/style";
import type { UiTokens } from "@toyart/style";
import { depthHex, halfPixel, pickOnColor, softShadow } from "./theme_colors.ts";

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

/** Fills whose label colour is picked for contrast (`--toy-color-on-<key>`). */
export const THEME_ON_KEYS = [
  "danger",
  "success",
  "warning",
] as const satisfies readonly ThemeColorKey[];

/** The size tokens and their variables, in write order. */
export const THEME_SIZE_VARIABLES = [
  ["--toy-radius-s", "ui.radius.s"],
  ["--toy-radius-m", "ui.radius.m"],
  ["--toy-radius-l", "ui.radius.l"],
  ["--toy-border-width", "ui.borderWidth"],
  ["--toy-depth", "ui.depth"],
] as const;

/** The font value while `readableFont` is on. */
export const READABLE_FONT = "var(--toy-font-readable)";
/** `--toy-letter-spacing` while `readableFont` is on (off: "normal"). */
export const READABLE_LETTER_SPACING = "0.02em";
/** `--toy-text-boost` (added to `--toy-text-min`) while `readableFont` is on (off: "0px"). */
export const READABLE_TEXT_BOOST = "2px";

/** Every custom property the theme writer owns, in write order. */
export const UI_THEME_VARIABLES: readonly string[] = [
  ...THEME_COLOR_KEYS.map((key) => `--toy-color-${key}`),
  ...THEME_DEPTH_KEYS.map((key) => `--toy-color-${key}-depth`),
  ...THEME_ON_KEYS.map((key) => `--toy-color-on-${key}`),
  ...THEME_SIZE_VARIABLES.map(([name]) => name),
  "--toy-shadow-soft",
  "--toy-font-display",
  "--toy-font-body",
  "--toy-glyph-bg",
  "--toy-glyph-accent",
  "--toy-letter-spacing",
  "--toy-text-boost",
];

/**
 * Pure: the variable values for a set of UI tokens (tests, the editor, docs tooling), with
 * `readableFont` off. Keys are exactly {@link UI_THEME_VARIABLES}.
 */
export function themeVariables(tokens: Readonly<UiTokens>): Readonly<Record<string, string>> {
  const colors = tokens.colors;
  const values: Record<string, string> = {};
  for (const key of THEME_COLOR_KEYS) values[`--toy-color-${key}`] = colors[key].toUpperCase();
  for (const key of THEME_DEPTH_KEYS) {
    const lab = hexToOklab(colors[key]);
    values[`--toy-color-${key}-depth`] = depthHex(lab[0], lab[1], lab[2]);
  }
  const text = colors.text.toUpperCase() as UiTokens["colors"]["text"];
  const panel = colors.panel.toUpperCase() as UiTokens["colors"]["panel"];
  for (const key of THEME_ON_KEYS) {
    values[`--toy-color-on-${key}`] = pickOnColor(colors[key], text, panel);
  }
  values["--toy-radius-s"] = halfPixel(tokens.radius.s);
  values["--toy-radius-m"] = halfPixel(tokens.radius.m);
  values["--toy-radius-l"] = halfPixel(tokens.radius.l);
  values["--toy-border-width"] = halfPixel(tokens.borderWidth);
  values["--toy-depth"] = halfPixel(tokens.depth);
  values["--toy-shadow-soft"] = softShadow(text);
  values["--toy-font-display"] = tokens.fontDisplay;
  values["--toy-font-body"] = tokens.fontBody;
  values["--toy-glyph-bg"] = panel;
  values["--toy-glyph-accent"] = colors.primary.toUpperCase();
  values["--toy-letter-spacing"] = "normal";
  values["--toy-text-boost"] = "0px";
  return values;
}
