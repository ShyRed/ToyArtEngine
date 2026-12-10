/**
 * The derived primitives of the Game UI Theme (UI-19, M22 contract §3.1, §3.2): the raised and
 * sunken surfaces, muted text, the selection and the axis colours, computed from the preset's
 * panel, text, focus, danger, success and secondary colours in OKLab with gamut mapping. The theme
 * writer, `themeVariables` and the High Contrast variant all call {@link derivedPrimitives}, so
 * the three agree exactly; it allocates and runs only when one of its input colours changed.
 *
 * Each derivation keeps its contrast pair of `TOKEN_CONTRAST_PAIRS` (§3.5) by construction:
 * muted text is pulled back toward the text colour, the selection gets thinner, and an axis colour
 * moves in lightness away from the sunken surface until its minimum is met.
 *
 * @module
 */

import { hexToOklab } from "@toyart/style";
import type { Hex } from "@toyart/core";
import {
  compositeOver,
  contrastingFill,
  contrastRatio,
  mixOklab,
  withLightness,
} from "./theme_colors.ts";

/** OKLCH lightness step of `--toy-p-surface-raised` above the panel (§3.1). */
export const SURFACE_RAISED_STEP = 0.03;
/** OKLCH lightness step of `--toy-p-surface-sunken` below the panel (§3.1). */
export const SURFACE_SUNKEN_STEP = 0.05;
/** How far muted text starts toward the panel (OKLab mix, §3.1). */
export const TEXT_MUTED_MIX = 0.35;
/** Smallest contrast of muted text on the panel and on the raised surface. */
export const TEXT_MUTED_RATIO = 4.5;
/** Opacity of the focus colour over the panel in `--toy-p-selection` (§3.1). */
export const SELECTION_ALPHA = 0.3;
/** Smallest contrast of text on the selection. */
export const SELECTION_TEXT_RATIO = 4.5;
/** Smallest contrast of an axis colour on the sunken surface (a UI part). */
export const AXIS_RATIO = 3;
/** Bisection steps of the mix searches. */
const SEARCH_STEPS = 24;

/** The colours the derived primitives are computed from (`#RRGGBB`). */
export interface DerivedInputs {
  readonly panel: string;
  readonly text: string;
  readonly focus: string;
  /** The x axis colour starts from it. */
  readonly danger: string;
  /** The y axis colour starts from it. */
  readonly success: string;
  /** The z axis colour starts from it. */
  readonly secondary: string;
}

/** The derived primitive keys, in write order; each is written as `--toy-p-<key>`. */
export const DERIVED_PRIMITIVE_KEYS = [
  "surface-raised",
  "surface-sunken",
  "text-muted",
  "selection",
  "axis-x",
  "axis-y",
  "axis-z",
] as const;

/** One derived primitive key. */
export type DerivedPrimitiveKey = (typeof DERIVED_PRIMITIVE_KEYS)[number];

/** The derived primitives of one theme, each `#RRGGBB`. */
export type DerivedPrimitives = Readonly<Record<DerivedPrimitiveKey, Hex>>;

/** Bisection on a mix amount in `[pass, fail]`: the largest amount that still passes. */
function largestPassing(
  pass: number,
  fail: number,
  passes: (amount: number) => boolean,
): number {
  for (let step = 0; step < SEARCH_STEPS; step++) {
    const middle = (pass + fail) / 2;
    if (passes(middle)) pass = middle;
    else fail = middle;
  }
  return pass;
}

/** `text` mixed toward `panel`, pulled back until it reaches 4.5:1 on every one of `grounds`. */
function mutedText(text: string, panel: string, grounds: readonly string[]): Hex {
  const passes = (amount: number) => {
    const hex = mixOklab(text, panel, amount);
    return grounds.every((ground) => contrastRatio(hex, ground) >= TEXT_MUTED_RATIO);
  };
  const amount = passes(TEXT_MUTED_MIX)
    ? TEXT_MUTED_MIX
    : largestPassing(0, TEXT_MUTED_MIX, passes);
  return mixOklab(text, panel, amount);
}

/** `focus` over `panel`, thinner until `text` reaches 4.5:1 on it. */
function selectionColor(focus: string, panel: string, text: string): Hex {
  const passes = (alpha: number) =>
    contrastRatio(text, compositeOver(focus, alpha, panel)) >= SELECTION_TEXT_RATIO;
  const alpha = passes(SELECTION_ALPHA)
    ? SELECTION_ALPHA
    : largestPassing(0, SELECTION_ALPHA, passes);
  return compositeOver(focus, alpha, panel);
}

/**
 * Pure: the derived primitives (M22 §3.1). The raised (+0.03) and sunken (−0.05) surfaces in
 * OKLCH lightness; muted text 35 % toward the panel, raised to 4.5:1 on the panel and the raised
 * surface; the opaque selection (focus at 30 % over the panel, thinner while text on it is under
 * 4.5:1); the axis colours (danger, success, secondary) moved away from the sunken surface until
 * each reaches 3:1 on it.
 */
export function derivedPrimitives(inputs: DerivedInputs): DerivedPrimitives {
  const panelL = hexToOklab(inputs.panel)[0];
  const raised = withLightness(inputs.panel, panelL + SURFACE_RAISED_STEP);
  const sunken = withLightness(inputs.panel, panelL - SURFACE_SUNKEN_STEP);
  const axisFarL = hexToOklab(sunken)[0] >= 0.5 ? 0 : 1;
  const axis = (fill: string) => contrastingFill(fill, sunken, axisFarL, AXIS_RATIO);
  return {
    "surface-raised": raised,
    "surface-sunken": sunken,
    "text-muted": mutedText(inputs.text, inputs.panel, [inputs.panel, raised]),
    selection: selectionColor(inputs.focus, inputs.panel, inputs.text),
    "axis-x": axis(inputs.danger),
    "axis-y": axis(inputs.success),
    "axis-z": axis(inputs.secondary),
  };
}
