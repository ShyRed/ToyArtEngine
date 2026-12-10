/**
 * Every token pair meets WCAG 2.2 AA in both theme sources and every variant (M22 contract §3.5,
 * invariant 2): the Game's UI Theme for diorama and storybook, normal and High Contrast, and the
 * Studio Theme dark and light. The tokens resolve through the real definitions of `tokens_css.ts`.
 *
 * Colour Vision Modes change only the Player Colours (`--toy-player-1..4`, M18 §13.2), none of the
 * UI colour primitives, so the normal and High Contrast variants cover them.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import { highContrastVariables } from "./high_contrast.ts";
import { STUDIO_THEME } from "./studio_theme.ts";
import { themeVariables } from "./theme_variables.ts";
import {
  contrastFailures,
  contrastRatio,
  TOKEN_CONTRAST_PAIRS,
  tokenResolver,
} from "./token_contrast.ts";

/** Every Game variant: its name and primitives. */
function gameVariants(): [string, Record<string, string>][] {
  return [dioramaPreset, storybookPreset].flatMap((preset) => {
    const base = { ...themeVariables(preset.ui) };
    return [
      [`${preset.id} normal`, base],
      [`${preset.id} high contrast`, { ...base, ...highContrastVariables(base) }],
    ] as [string, Record<string, string>][];
  });
}

/** Failure lines naming source, variant, pair, ratio and minimum. */
function report(source: "game" | "studio", variant: string, primitives: Record<string, string>) {
  return contrastFailures(tokenResolver(primitives), source).map(({ pair, ratio }) =>
    `${source} ${variant}: ${pair.fg} on ${pair.bg} is ${ratio}:1, needs ${pair.min}:1`
  );
}

Deno.test("contrastRatio is WCAG 2.2: black on white 21, a colour on itself 1", () => {
  assertAlmostEquals(contrastRatio("#000000", "#FFFFFF"), 21, 1e-9);
  assertEquals(contrastRatio("#7F7F7F", "#7F7F7F"), 1);
});

Deno.test("the pairs cover the contract's list (§3.5)", () => {
  const names = TOKEN_CONTRAST_PAIRS.map((pair) => `${pair.fg}/${pair.bg}`);
  for (
    const expected of [
      "--toy-color-text/--toy-color-panel",
      "--toy-color-text-muted/--toy-color-surface-raised",
      "--toy-color-on-accent/--toy-color-accent",
      "--toy-color-on-warning/--toy-color-warning",
      "--toy-color-border/--toy-color-panel",
      "--toy-color-focus/--toy-color-surface-sunken",
      "--toy-color-on-plate/--toy-color-plate",
      "--toy-color-text/--toy-color-selection",
      "--toy-color-axis-z/--toy-color-surface-sunken",
    ]
  ) {
    assert(names.includes(expected), expected);
  }
});

Deno.test("every Game UI Theme variant meets every pair (diorama, storybook; normal, high contrast)", () => {
  const failures = gameVariants().flatMap(([variant, primitives]) =>
    report("game", variant, primitives)
  );
  assertEquals(failures, []);
});

Deno.test("both Studio Theme variants meet every pair", () => {
  const failures = (["dark", "light"] as const).flatMap((variant) =>
    report("studio", variant, { ...STUDIO_THEME[variant] })
  );
  assertEquals(failures, []);
});

Deno.test("a failing pair is reported with its ratio and minimum", () => {
  const primitives = { ...STUDIO_THEME.dark, "--toy-p-text": "#2A2B2F" };
  const lines = report("studio", "dark (broken)", primitives);
  assert(
    lines.some((line) => line.startsWith("studio dark (broken): --toy-color-text on")),
    lines.join("\n"),
  );
});
