/**
 * The Studio Theme (EDT-27, M22 contract §6, ADR 0137): the dark and light theme of the engine's
 * own tools (editor, Dev Tools, Tool Dock, profiler, console). It is the second theme source: it
 * writes the same primitive tier (`--toy-p-*`) as the Game's UI Theme, on
 * `[data-toyart-studio="dark"|"light"]`, so component CSS written on semantic and component tokens
 * reads correctly under either.
 *
 * - Dense neutral greys (OKLCH chroma ≤ 0.01) for panel, raised, sunken and border; one amber
 *   accent (dark `#FFB020`, light a darker amber at 3:1 or more on the light panel), the focus
 *   ring in the accent; danger, warning, success; axis colours.
 * - Inter for text (`--toy-font-ui`), JetBrains Mono for numbers and code; sizes 11 (dense row
 *   labels only), 12 (default), 13, 15, 18, 22 px; Studio text does not follow the Player's Text
 *   Scale. The 4 px grid; rows 24 px, toolbar buttons and tab strips 28 px.
 * - `studioThemeCss()` loads only with the editor or the dev tools: nothing eager imports this
 *   module (§2.3), so neither its CSS nor the Studio fonts reach a plain production bundle.
 *
 * Token-definition file: allowed to hold literal colours (§3.4). Every pair of
 * `TOKEN_CONTRAST_PAIRS` holds for both variants (`token_contrast_test.ts`).
 *
 * @module
 */

import { fontStack } from "../fonts/font_families.ts";
import { fontFacesCss } from "../fonts/font_face_css.ts";
import { STUDIO_FONT_FILES } from "../fonts/studio_font_faces.g.ts";
import { registerStudioFontFiles } from "../fonts/ui_fonts.ts";
import { depthHex } from "./theme_colors.ts";
import { hexToOklab } from "@toyart/style";
import { DERIVED_PRIMITIVE_KEYS, derivedPrimitives } from "./theme_derived.ts";
import { tokensCss } from "./tokens_css.ts";
import { STUDIO_COMPONENTS_CSS, STUDIO_SCOPE } from "./studio_components_css.ts";

/** A Studio Theme variant. */
export type StudioVariant = "dark" | "light";

/** The primitives of one Studio variant. */
export interface StudioPalette {
  readonly [primitive: `--toy-p-${string}`]: string;
}

/** The hand-picked colours of a variant; the rest is derived (TUNED, §6.1). */
interface StudioColors {
  readonly panel: string;
  readonly border: string;
  readonly text: string;
  readonly accent: string;
  readonly onAccent: string;
  readonly secondary: string;
  readonly onSecondary: string;
  readonly success: string;
  readonly onSuccess: string;
  readonly warning: string;
  readonly onWarning: string;
  readonly danger: string;
  readonly onDanger: string;
  readonly axis: readonly [x: string, y: string, z: string];
  readonly backdrop: string;
}

/** Dark (default): a near-black neutral panel, the amber accent `#FFB020`. */
const DARK: StudioColors = {
  panel: "#1E1F22",
  border: "#707379",
  text: "#E6E7EA",
  accent: "#FFB020",
  onAccent: "#1A1A1C",
  secondary: "#6AAEFF",
  onSecondary: "#111214",
  success: "#4CC38A",
  onSuccess: "#111214",
  warning: "#F2C443",
  onWarning: "#111214",
  danger: "#F26B72",
  onDanger: "#111214",
  axis: ["#F26B72", "#5FCF7A", "#6AAEFF"],
  backdrop: "#000000",
};

/** Light: a near-white neutral panel, a darker amber accent that keeps 3:1 on it. */
const LIGHT: StudioColors = {
  panel: "#F4F5F7",
  border: "#868688",
  text: "#1D1E22",
  accent: "#9A5C00",
  onAccent: "#FFFFFF",
  secondary: "#1F68C4",
  onSecondary: "#FFFFFF",
  success: "#1C7A4B",
  onSuccess: "#FFFFFF",
  warning: "#F2C230",
  onWarning: "#1D1E22",
  danger: "#C22F3A",
  onDanger: "#FFFFFF",
  axis: ["#C22F3A", "#1C7A4B", "#1F68C4"],
  backdrop: "#1D1E22",
};

/** Studio type sizes in px, xs..xxl (TUNED, §6.1). */
const STUDIO_TEXT_PX = [11, 12, 13, 15, 18, 22] as const;
const TEXT_SIZES = ["xs", "s", "m", "l", "xl", "xxl"] as const;

/** The full primitive set of a variant: the colours above, derived surfaces, type, motion. */
function studioPalette(colors: StudioColors): StudioPalette {
  const derived = derivedPrimitives({
    panel: colors.panel,
    text: colors.text,
    focus: colors.accent,
    danger: colors.axis[0],
    success: colors.axis[1],
    secondary: colors.axis[2],
  });
  const depth = (hex: string) => {
    const [l, a, b] = hexToOklab(hex);
    return depthHex(l, a, b);
  };
  const palette: Record<string, string> = {
    "--toy-p-panel": colors.panel,
    "--toy-p-border": colors.border,
    "--toy-p-text": colors.text,
    "--toy-p-focus": colors.accent,
    "--toy-p-accent": colors.accent,
    "--toy-p-on-accent": colors.onAccent,
    "--toy-p-primary": colors.accent,
    "--toy-p-on-primary": colors.onAccent,
    "--toy-p-secondary": colors.secondary,
    "--toy-p-on-secondary": colors.onSecondary,
    "--toy-p-success": colors.success,
    "--toy-p-on-success": colors.onSuccess,
    "--toy-p-warning": colors.warning,
    "--toy-p-on-warning": colors.onWarning,
    "--toy-p-danger": colors.danger,
    "--toy-p-on-danger": colors.onDanger,
    "--toy-p-backdrop": `color-mix(in srgb, ${colors.backdrop} 55%, transparent)`,
  };
  for (const key of ["panel", "primary", "secondary", "success", "warning", "danger"]) {
    palette[`--toy-p-${key}-depth`] = depth(palette[`--toy-p-${key}`]);
  }
  for (const key of DERIVED_PRIMITIVE_KEYS) palette[`--toy-p-${key}`] = derived[key];
  palette["--toy-p-axis-x"] = colors.axis[0];
  palette["--toy-p-axis-y"] = colors.axis[1];
  palette["--toy-p-axis-z"] = colors.axis[2];
  return palette as StudioPalette;
}

/** The Studio primitives of both variants (colours). */
export const STUDIO_THEME: Readonly<Record<StudioVariant, StudioPalette>> = {
  dark: /* @__PURE__ */ studioPalette(DARK),
  light: /* @__PURE__ */ studioPalette(LIGHT),
};

/** Primitives that are the same in both variants: radii, borders, fonts, type, motion, focus ring. */
function studioSharedPrimitives(): Readonly<Record<string, string>> {
  return {
    "--toy-p-radius-s": "3px",
    "--toy-p-radius-m": "4px",
    "--toy-p-radius-l": "6px",
    "--toy-p-border-width": "1px",
    "--toy-p-depth": "0px",
    "--toy-p-shadow-soft": "0 4px 16px color-mix(in srgb, #000000 40%, transparent)",
    "--toy-p-font-display": fontStack("ui"),
    "--toy-p-font-body": fontStack("ui"),
    "--toy-p-font-readable": fontStack("readable"),
    "--toy-p-font-ui": fontStack("ui"),
    "--toy-p-font-mono": fontStack("mono"),
    "--toy-p-letter-spacing": "normal",
    "--toy-p-text-boost": "0px",
    "--toy-p-density": "1",
    ...Object.fromEntries(
      TEXT_SIZES.map((size, i) => [`--toy-p-text-${size}`, `${STUDIO_TEXT_PX[i]}px`]),
    ),
    "--toy-p-motion-fast": "80ms",
    "--toy-p-motion-base": "140ms",
    "--toy-p-motion-slow": "220ms",
    "--toy-p-focus-ring-width": "2px",
    "--toy-p-focus-ring-offset": "1px",
    "--toy-p-caption-fg": "#FFFFFF",
    "--toy-p-caption-bg": "#000000",
    "--toy-p-fade": "#000000",
  };
}

/** Declarations of a primitive record, one per line. */
function declarations(values: StudioPalette | Readonly<Record<string, string>>): string {
  return Object.entries(values).map(([name, value]) => `  ${name}: ${value};\n`).join("");
}

/**
 * Studio primitives for `[data-toyart-studio="<variant>"]`, the tokens, the Studio fonts and the
 * shared Studio component CSS (`studio_components_css.ts`, classes `tae-*`).
 */
export function studioThemeCss(): string {
  registerStudioFontFiles(STUDIO_FONT_FILES); // `ui.fonts` loads Studio roles from it (§2.3)
  const variants = (["dark", "light"] as const).map((variant) =>
    `${STUDIO_SCOPE}[data-toyart-studio="${variant}"] {\n  color-scheme: ${variant};\n${
      declarations(STUDIO_THEME[variant])
    }}\n`
  ).join("");
  return fontFacesCss(STUDIO_FONT_FILES, ["Inter", "JetBrains Mono"]) +
    `${STUDIO_SCOPE} {\n${declarations(studioSharedPrimitives())}  --toy-text-scale: 1;\n` +
    `  --toy-text-min: var(--toy-p-text-s);\n}\n` + variants + tokensCss(STUDIO_SCOPE) +
    STUDIO_COMPONENTS_CSS;
}
