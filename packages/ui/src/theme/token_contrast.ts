/**
 * The contrast rules of the Design Tokens (UI-19, M22 contract §3.5): the token pairs that must
 * meet WCAG 2.2 AA under every theme source and variant, and a resolver that evaluates a token to
 * a colour from a set of primitives the way the cascade does (`var()` with fallbacks,
 * `color-mix(in srgb, … N%, transparent)` and hex), so `token_contrast_test.ts` and
 * `tokens_test.ts` check the real definitions of `tokens_css.ts`, not a copy of them.
 *
 * A translucent token (the backdrop, the HUD plate) is composited over the panel before its
 * contrast is measured.
 *
 * @module
 */

import type { Hex } from "@toyart/core";
import { compositeOver, contrastRatio } from "./theme_colors.ts";
import { COMPONENT_DEFINITIONS, SEMANTIC_DEFINITIONS, type TokenDefinition } from "./tokens_css.ts";

export { contrastRatio };

/** One foreground/background token pair and its WCAG 2.2 minimum. */
export interface TokenContrastPair {
  /** Semantic (or component) token drawn on top. */
  readonly fg: string;
  /** Semantic (or component) token behind it. */
  readonly bg: string;
  /** 4.5 for text, 3 for large text (≥ 24 px, or ≥ 18.66 px bold) and UI parts. */
  readonly min: 4.5 | 3;
  /** The theme sources the pair applies to; default both. */
  readonly sources?: readonly ("game" | "studio")[];
}

/** A pair of `--toy-color-<fg>` on `--toy-color-<bg>`. */
function pair(
  fg: string,
  bg: string,
  min: 4.5 | 3,
  sources?: readonly ("game" | "studio")[],
): TokenContrastPair {
  return { fg: `--toy-color-${fg}`, bg: `--toy-color-${bg}`, min, sources };
}

/** Labels on fills: 4.5:1 in the Studio, 3:1 for the Game's large bold button labels (M05 §6). */
const LABELS: readonly TokenContrastPair[] = [
  "accent",
  "primary",
  "secondary",
  "danger",
  "success",
  "warning",
].flatMap((fill) => [
  pair(`on-${fill}`, fill, 4.5, ["studio"]),
  pair(`on-${fill}`, fill, 3, ["game"]),
]);

/** Every token pair that must meet its WCAG 2.2 ratio (§3.5). */
export const TOKEN_CONTRAST_PAIRS: readonly TokenContrastPair[] = [
  pair("text", "panel", 4.5),
  pair("text", "surface-raised", 4.5),
  pair("text", "surface-sunken", 4.5),
  pair("text-muted", "panel", 4.5),
  pair("text-muted", "surface-raised", 4.5),
  ...LABELS,
  pair("border", "panel", 3),
  pair("focus", "panel", 3),
  pair("focus", "surface-sunken", 3),
  pair("on-plate", "plate", 4.5),
  pair("text", "selection", 4.5),
  pair("axis-x", "surface-sunken", 3),
  pair("axis-y", "surface-sunken", 3),
  pair("axis-z", "surface-sunken", 3),
  { fg: "--toy-tooltip-fg", bg: "--toy-tooltip-bg", min: 4.5 },
];

/** A colour with its opacity. */
interface Paint {
  readonly hex: Hex;
  readonly alpha: number;
}

/** Splits `text` at top-level commas (commas inside parentheses stay). */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "(") depth++;
    else if (char === ")") depth--;
    else if (char === "," && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

/** The arguments of `name(…)` when `value` is exactly one such call, else null. */
function callArguments(value: string, name: string): string[] | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith(`${name}(`) || !trimmed.endsWith(")")) return null;
  return splitTopLevel(trimmed.slice(name.length + 1, -1));
}

/** Resolves tokens to colours from primitives and the token definitions. */
export interface TokenResolver {
  /** The token's colour, a translucent one composited over `--toy-color-panel`. */
  color(name: string): Hex;
}

/**
 * A resolver over `primitives` (`--toy-p-*` values) and the definitions of `tokens_css.ts`.
 * `overrides` stand for declarations that win over the definitions (a Game's inline semantic
 * token, a high-contrast rule). Throws on a token it cannot resolve to a colour.
 */
export function tokenResolver(
  primitives: Readonly<Record<string, string>>,
  overrides: readonly TokenDefinition[] = [],
): TokenResolver {
  const definitions = new Map<string, string>([
    ...SEMANTIC_DEFINITIONS,
    ...COMPONENT_DEFINITIONS,
    ...overrides,
  ]);
  const declared = (name: string): string | undefined => definitions.get(name) ?? primitives[name];

  const evaluate = (value: string, seen: readonly string[]): Paint | null => {
    const text = value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(text)) return { hex: text.toUpperCase() as Hex, alpha: 1 };
    if (text === "transparent") return null;
    const variable = callArguments(text, "var");
    if (variable !== null) {
      const [name, ...fallback] = variable;
      const found = declared(name);
      if (found !== undefined && !seen.includes(name)) {
        const paint = evaluate(found, [...seen, name]);
        if (paint !== null) return paint;
      }
      return fallback.length > 0 ? evaluate(fallback.join(", "), seen) : null;
    }
    const mix = callArguments(text, "color-mix");
    if (mix !== null && mix.length === 3 && mix[0] === "in srgb" && mix[2] === "transparent") {
      const match = /^(.*)\s+([\d.]+)%$/.exec(mix[1]);
      if (match === null) return null;
      const inner = evaluate(match[1], seen);
      return inner === null
        ? null
        : { hex: inner.hex, alpha: inner.alpha * Number(match[2]) / 100 };
    }
    return null;
  };

  const opaque = (name: string, seen: readonly string[]): Hex => {
    const value = declared(name);
    const paint = value === undefined ? null : evaluate(value, [...seen, name]);
    if (paint === null) throw new Error(`token ${name} does not resolve to a colour`);
    if (paint.alpha >= 1) return paint.hex;
    const ground = opaque("--toy-color-panel", [...seen, name]);
    return compositeOver(paint.hex, paint.alpha, ground);
  };

  return { color: (name) => opaque(name, []) };
}

/** One failed pair: where, which, the measured ratio and its minimum. */
export interface ContrastFailure {
  readonly pair: TokenContrastPair;
  readonly ratio: number;
}

/** The pairs of `source` that `resolver` fails (ratios rounded down to 2 decimals). */
export function contrastFailures(
  resolver: TokenResolver,
  source: "game" | "studio",
): ContrastFailure[] {
  const failures: ContrastFailure[] = [];
  for (const entry of TOKEN_CONTRAST_PAIRS) {
    if (entry.sources !== undefined && !entry.sources.includes(source)) continue;
    const ratio = contrastRatio(resolver.color(entry.fg), resolver.color(entry.bg));
    if (ratio < entry.min) failures.push({ pair: entry, ratio: Math.floor(ratio * 100) / 100 });
  }
  return failures;
}
