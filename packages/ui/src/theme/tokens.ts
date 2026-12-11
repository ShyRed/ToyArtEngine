/**
 * The Design Token vocabulary (UI-19, M22 contract §3.1, ADR 0137): one `--toy-` prefix in three
 * tiers.
 *
 * - **Primitive** (`--toy-p-*`): raw values written by a theme source: the Game's UI Theme
 *   (`theme_writer.ts`, from the Style Vector) on the Overlay root, or the Studio Theme
 *   (`studio_theme.ts`) on `[data-toyart-studio]`. Component CSS never reads a primitive.
 * - **Semantic** ({@link SEMANTIC_TOKENS}): a role (`--toy-color-panel`, `--toy-space-4`, …), read
 *   by component tokens and by Game CSS. Defined as `var()` of primitives by `tokens_css.ts`
 *   (the layout tokens `--toy-safe-*`, `--toy-gutter`, `--toy-text-min`, … by `BASE_CSS`).
 * - **Component** ({@link COMPONENT_TOKENS}): a part of a widget (`--toy-button-bg`, …), read by
 *   component CSS only. Defined as `var()` of semantic tokens by `tokens_css.ts`.
 *
 * {@link ANIMATED_TOKENS} are registered with `@property` so transitions interpolate them (§3.6).
 *
 * @module
 */

/** The three token tiers (ADR 0137). */
export const TOKEN_TIERS = ["primitive", "semantic", "component"] as const;
/** One token tier. */
export type TokenTier = typeof TOKEN_TIERS[number];

/** The UI Theme colour roles of M05 (`--toy-color-<key>`). */
const COLOR_ROLES = [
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
  // M22 (§3.1)
  "surface-raised",
  "surface-sunken",
  "text-muted",
  "accent",
  "on-accent",
  "selection",
  "backdrop",
  "plate",
  "on-plate",
  "axis-x",
  "axis-y",
  "axis-z",
  "caption-fg",
  "caption-bg",
] as const;

/** Semantic tokens: a role, read by component tokens and by Game CSS. Values are `var()` of primitives. */
export const SEMANTIC_TOKENS: readonly string[] = [
  ...COLOR_ROLES.map((role) => `--toy-color-${role}`),
  "--toy-radius-s",
  "--toy-radius-m",
  "--toy-radius-l",
  "--toy-border-width",
  "--toy-depth",
  "--toy-shadow-soft",
  "--toy-font-display",
  "--toy-font-body",
  "--toy-font-readable",
  "--toy-font-ui",
  "--toy-font-mono",
  "--toy-letter-spacing",
  "--toy-text-boost",
  "--toy-text-scale",
  "--toy-text-min",
  "--toy-touch-min",
  "--toy-gutter",
  "--toy-safe-top",
  "--toy-safe-right",
  "--toy-safe-bottom",
  "--toy-safe-left",
  "--toy-player-1",
  "--toy-player-2",
  "--toy-player-3",
  "--toy-player-4",
  "--toy-glyph-bg",
  "--toy-glyph-accent",
  "--toy-fade",
  "--toy-density",
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((step) => `--toy-space-${step}`),
  ...["xs", "s", "m", "l", "xl", "xxl"].map((size) => `--toy-text-${size}`),
  "--toy-motion-fast",
  "--toy-motion-base",
  "--toy-motion-slow",
  "--toy-ease-out-back",
  "--toy-ease-snappy",
  "--toy-focus-ring-width",
  "--toy-focus-ring-offset",
];

/** Component tokens: a part of a widget, read by component CSS only. Values are `var()` of semantic tokens. */
export const COMPONENT_TOKENS: readonly string[] = [
  "--toy-button-bg",
  "--toy-button-fg",
  "--toy-button-border",
  "--toy-button-depth",
  "--toy-panel-bg",
  "--toy-panel-fg",
  "--toy-panel-border",
  "--toy-field-bg",
  "--toy-field-fg",
  "--toy-field-border",
  "--toy-tab-fg",
  "--toy-tab-active-fg",
  "--toy-tab-active-bar",
  "--toy-hud-plate-bg",
  "--toy-hud-plate-fg",
  "--toy-hud-fill",
  "--toy-dialog-plate-bg",
  "--toy-dialog-plate-fg",
  "--toy-toast-bg",
  "--toy-toast-fg",
  "--toy-tooltip-bg",
  "--toy-tooltip-fg",
  "--toy-focus-ring-color",
  "--toy-scrollbar-thumb",
];

/** A token registered with `@property` (§3.6). */
export interface AnimatedToken {
  readonly name: string;
  readonly syntax: "<color>" | "<number>" | "<length>" | "<percentage>";
  readonly inherits: boolean;
  readonly initialValue: string;
}

/** Tokens registered with `@property` because they animate (§3.6). */
export const ANIMATED_TOKENS: readonly AnimatedToken[] = [
  { name: "--toy-button-bg", syntax: "<color>", inherits: true, initialValue: "transparent" },
  { name: "--toy-hud-fill", syntax: "<number>", inherits: true, initialValue: "1" },
  {
    name: "--toy-focus-ring-color",
    syntax: "<color>",
    inherits: true,
    initialValue: "transparent",
  },
];
