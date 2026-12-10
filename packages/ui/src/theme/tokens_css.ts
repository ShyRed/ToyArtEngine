/**
 * The semantic and component tiers as CSS (UI-19, M22 contract §3.3, ADR 0137): one definition
 * table each, formatted for a scope selector by {@link tokensCss}. `BASE_CSS` includes
 * `tokensCss("[data-toyart-overlay]")` (the Game's UI Theme writes the primitives inline on the
 * Overlay root); the Studio Theme includes `tokensCss("[data-toyart-studio]")` after its own
 * primitives. Because each scope redefines the semantic tokens from its own primitives, a Studio
 * panel inside the Overlay reads the Studio palette, and a Game that sets a semantic token
 * (`--toy-color-primary`) inline on the Overlay root still overrides the preset.
 *
 * Token-definition file: one of the few files allowed to hold literal colours (§3.4). Every
 * translucent token (`backdrop`, `plate`) is a `color-mix` of an opaque primitive, and a Studio
 * palette may replace it with its own `--toy-p-backdrop` / `--toy-p-plate`.
 *
 * @module
 */

import { fontStack } from "../fonts/font_families.ts";
import { ANIMATED_TOKENS } from "./tokens.ts";

/** A token and its CSS value. */
export type TokenDefinition = readonly [name: string, value: string];

/** `var(--toy-p-<key>)`. */
const p = (key: string) => `var(--toy-p-${key})`;

/** A semantic colour token over its primitive of the same key. */
const color = (key: string): TokenDefinition => [`--toy-color-${key}`, p(key)];

/** The semantic tier (§3.1): every value is `var()` of primitives (and constants for easings). */
export const SEMANTIC_DEFINITIONS: readonly TokenDefinition[] = [
  ...[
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
    "panel-depth",
    "primary-depth",
    "secondary-depth",
    "success-depth",
    "warning-depth",
    "danger-depth",
    "on-danger",
    "on-success",
    "on-warning",
    "surface-raised",
    "surface-sunken",
    "text-muted",
    "selection",
    "axis-x",
    "axis-y",
    "axis-z",
    "caption-fg",
    "caption-bg",
  ].map(color),
  ["--toy-color-accent", "var(--toy-p-accent, var(--toy-p-primary))"],
  ["--toy-color-on-accent", "var(--toy-p-on-accent, var(--toy-p-on-primary))"],
  [
    "--toy-color-backdrop",
    "var(--toy-p-backdrop, color-mix(in srgb, var(--toy-p-text) 55%, transparent))",
  ],
  [
    "--toy-color-plate",
    "var(--toy-p-plate, color-mix(in srgb, var(--toy-p-text) 72%, transparent))",
  ],
  ["--toy-color-on-plate", "var(--toy-p-on-plate, var(--toy-p-panel))"],
  ["--toy-radius-s", p("radius-s")],
  ["--toy-radius-m", p("radius-m")],
  ["--toy-radius-l", p("radius-l")],
  ["--toy-border-width", p("border-width")],
  ["--toy-depth", p("depth")],
  ["--toy-shadow-soft", p("shadow-soft")],
  ["--toy-font-display", p("font-display")],
  ["--toy-font-body", p("font-body")],
  ["--toy-font-readable", p("font-readable")],
  ["--toy-font-ui", p("font-ui")],
  ["--toy-font-mono", p("font-mono")],
  ["--toy-letter-spacing", "var(--toy-p-letter-spacing, normal)"],
  ["--toy-text-boost", "var(--toy-p-text-boost, 0px)"],
  ["--toy-glyph-bg", p("panel")],
  ["--toy-glyph-accent", p("primary")],
  ["--toy-fade", p("fade")],
  ["--toy-density", "var(--toy-p-density, 1)"],
  ...[4, 8, 12, 16, 20, 24, 32, 40].map((px, index): TokenDefinition => [
    `--toy-space-${index + 1}`,
    `calc(${px}px * var(--toy-density))`,
  ]),
  ...["xs", "s", "m", "l", "xl", "xxl"].map((size): TokenDefinition => [
    `--toy-text-${size}`,
    p(`text-${size}`),
  ]),
  ["--toy-motion-fast", p("motion-fast")],
  ["--toy-motion-base", p("motion-base")],
  ["--toy-motion-slow", p("motion-slow")],
  ["--toy-ease-out-back", "cubic-bezier(0.34, 1.56, 0.64, 1)"],
  ["--toy-ease-snappy", "cubic-bezier(0.2, 0, 0, 1)"],
  ["--toy-focus-ring-width", p("focus-ring-width")],
  ["--toy-focus-ring-offset", p("focus-ring-offset")],
];

/** The component tier (§3.1): every value is `var()` of semantic tokens. */
export const COMPONENT_DEFINITIONS: readonly TokenDefinition[] = [
  ["--toy-button-bg", "var(--toy-color-panel)"],
  ["--toy-button-fg", "var(--toy-color-text)"],
  ["--toy-button-border", "var(--toy-color-border)"],
  ["--toy-button-depth", "var(--toy-color-panel-depth)"],
  ["--toy-panel-bg", "var(--toy-color-panel)"],
  ["--toy-panel-fg", "var(--toy-color-text)"],
  ["--toy-panel-border", "var(--toy-color-border)"],
  ["--toy-field-bg", "var(--toy-color-surface-sunken)"],
  ["--toy-field-fg", "var(--toy-color-text)"],
  ["--toy-field-border", "var(--toy-color-border)"],
  ["--toy-tab-fg", "var(--toy-color-text-muted)"],
  ["--toy-tab-active-fg", "var(--toy-color-text)"],
  ["--toy-tab-active-bar", "var(--toy-color-accent)"],
  ["--toy-hud-plate-bg", "var(--toy-color-plate)"],
  ["--toy-hud-plate-fg", "var(--toy-color-on-plate)"],
  ["--toy-hud-fill", "1"],
  ["--toy-dialog-plate-bg", "var(--toy-color-panel)"],
  ["--toy-dialog-plate-fg", "var(--toy-color-text)"],
  ["--toy-toast-bg", "var(--toy-color-panel)"],
  ["--toy-toast-fg", "var(--toy-color-text)"],
  ["--toy-tooltip-bg", "var(--toy-color-text)"],
  ["--toy-tooltip-fg", "var(--toy-color-panel)"],
  ["--toy-focus-ring-color", "var(--toy-color-focus)"],
  ["--toy-scrollbar-thumb", "var(--toy-color-border)"],
];

/**
 * The primitives of the Game UI Theme that do not come from the Style Vector (§3.1): fonts that
 * are not in the Style Preset, the type scale (× Text Scale, never under `--toy-text-min`), the
 * 4 px grid density, motion, the focus ring, the Level fade and the caption colours.
 */
export const GAME_STATIC_PRIMITIVES: readonly TokenDefinition[] = [
  ["--toy-p-font-readable", fontStack("readable")],
  ["--toy-p-font-ui", "var(--toy-p-font-body)"],
  ["--toy-p-font-mono", fontStack("mono")],
  ["--toy-p-density", "1"],
  ...([["xs", 14], ["s", 16], ["m", 18], ["l", 22], ["xl", 28], ["xxl", 40]] as const).map((
    [size, px],
  ): TokenDefinition => [
    `--toy-p-text-${size}`,
    `max(var(--toy-text-min), calc(${px}px * var(--toy-text-scale)))`,
  ]),
  ["--toy-p-motion-fast", "120ms"],
  ["--toy-p-motion-base", "220ms"],
  ["--toy-p-motion-slow", "360ms"],
  ["--toy-p-focus-ring-width", "3px"],
  ["--toy-p-focus-ring-offset", "3px"],
  ["--toy-p-fade", "#1B1A2A"],
  ["--toy-p-caption-fg", "#FFFFFF"],
  ["--toy-p-caption-bg", "#000000"],
];

/** Declarations, one per line, indented. */
function declarations(definitions: readonly TokenDefinition[]): string {
  return definitions.map(([name, value]) => `  ${name}: ${value};\n`).join("");
}

/** The `@property` rules of {@link ANIMATED_TOKENS} (identical text each time, so repeats are harmless). */
export function animatedTokenRules(): string {
  return ANIMATED_TOKENS.map((token) =>
    `@property ${token.name} { syntax: "${token.syntax}"; inherits: ${token.inherits}; initial-value: ${token.initialValue}; }\n`
  ).join("");
}

/** Semantic + component tier definitions for one scope selector, plus @property rules (once per document). */
export function tokensCss(scope: string): string {
  return `${animatedTokenRules()}${scope} {
${declarations(SEMANTIC_DEFINITIONS)}${declarations(COMPONENT_DEFINITIONS)}}
${scope}[data-toy-high-contrast="true"] {
  --toy-focus-ring-width: 4px;
  --toy-color-backdrop: color-mix(in srgb, var(--toy-p-text) 70%, transparent);
}
`;
}

/**
 * The Game's static primitives for the Overlay root (`BASE_CSS`), with every motion duration at
 * 0 ms under reduced motion (§3.1).
 */
export function gamePrimitivesCss(scope: string): string {
  return `${scope} {
${declarations(GAME_STATIC_PRIMITIVES)}}
${scope}[data-toy-reduce-motion="true"] {
  --toy-p-motion-fast: 0ms;
  --toy-p-motion-base: 0ms;
  --toy-p-motion-slow: 0ms;
}
`;
}
