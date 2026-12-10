/**
 * The selected Game tab (M22 contract §3.5): its label is `--toy-color-on-primary` on the
 * `--toy-color-primary` fill, the pair `TOKEN_CONTRAST_PAIRS` checks, so a UI Theme whose `text`
 * differs from its on-primary colour (dark text for a light panel, a dark primary) still renders a
 * readable selected tab.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { dioramaPreset } from "@toyart/style";
import { themeVariables } from "../theme/theme_variables.ts";
import { contrastRatio, TOKEN_CONTRAST_PAIRS, tokenResolver } from "../theme/token_contrast.ts";
import { CONTROL_CSS } from "./controls_css.ts";

const SELECTED_TAB = '.toy-tab[aria-selected="true"]';

/** The value of `property` in the rule of `selector`. */
function declaration(selector: string, property: string): string {
  const rule = CONTROL_CSS.split("\n").find((line) => line.includes(` ${selector} {`));
  assert(rule !== undefined, selector);
  const match = new RegExp(`[{;]\\s*${property}:\\s*([^;]+);`).exec(rule);
  assert(match !== null, `${selector} ${property}`);
  return match[1].trim();
}

/** The token name of a plain `var(--name)` value. */
function tokenOf(value: string): string {
  const match = /^var\((--[\w-]+)\)$/.exec(value);
  assert(match !== null, value);
  return match[1];
}

Deno.test("the selected Game tab draws on-primary on the primary fill, a checked pair", () => {
  assertEquals(declaration(SELECTED_TAB, "color"), "var(--toy-color-on-primary)");
  assertEquals(declaration(SELECTED_TAB, "background"), "var(--toy-color-primary)");
  assert(
    TOKEN_CONTRAST_PAIRS.some((pair) =>
      pair.fg === "--toy-color-on-primary" && pair.bg === "--toy-color-primary" &&
      (pair.sources === undefined || pair.sources.includes("game"))
    ),
  );
});

Deno.test("dark text on a light panel with a dark primary keeps the selected tab readable", () => {
  const resolver = tokenResolver({
    ...themeVariables({
      ...dioramaPreset.ui,
      colors: {
        ...dioramaPreset.ui.colors,
        primary: "#2A2F6B",
        "on-primary": "#FFF8EC",
        text: "#1E1E24",
        panel: "#FFF8EC",
      },
    }),
  });
  const fill = resolver.color(tokenOf(declaration(SELECTED_TAB, "background")));
  const label = resolver.color(tokenOf(declaration(SELECTED_TAB, "color")));
  assert(contrastRatio(label, fill) >= 3, `${label} on ${fill}`);
  assert(contrastRatio(resolver.color("--toy-color-text"), fill) < 3, "text alone would fail");
});
